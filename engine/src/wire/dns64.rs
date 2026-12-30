use super::{error_reply, matching_reply, number, question_end, question_name};
use std::net::{Ipv4Addr, Ipv6Addr};
use std::str::FromStr;

#[derive(Clone, Copy)]
pub struct Dns64Prefix {
    octets: [u8; 16],
    bytes: usize,
}

impl FromStr for Dns64Prefix {
    type Err = &'static str;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        let (network, length) = value
            .split_once('/')
            .ok_or("DNS64 requires an IPv6 prefix in CIDR form")?;
        let octets = network
            .parse::<Ipv6Addr>()
            .map_err(|_| "invalid DNS64 IPv6 network")?
            .octets();
        let length: usize = length.parse().map_err(|_| "invalid DNS64 prefix length")?;
        if !matches!(length, 32 | 40 | 48 | 56 | 64 | 96) {
            return Err("DNS64 prefix length must be 32, 40, 48, 56, 64 or 96");
        }
        let bytes = length / 8;
        if octets[bytes..].iter().any(|&byte| byte != 0) || octets[8] != 0 {
            return Err("DNS64 prefix must be aligned with the reserved byte set to zero");
        }
        Ok(Self { octets, bytes })
    }
}

impl Dns64Prefix {
    pub fn embed(self, address: Ipv4Addr) -> Option<Ipv6Addr> {
        // RFC 6052 prohibits using the well-known prefix with non-global IPv4.
        if self.bytes == 12
            && self.octets == "64:ff9b::".parse::<Ipv6Addr>().unwrap().octets()
            && !global_ipv4(address)
        {
            return None;
        }
        let mut result = self.octets;
        let ip = address.octets();
        if self.bytes == 12 {
            result[12..].copy_from_slice(&ip);
        } else {
            let before_reserved_byte = (8 - self.bytes).min(4);
            result[self.bytes..self.bytes + before_reserved_byte]
                .copy_from_slice(&ip[..before_reserved_byte]);
            result[9..9 + 4 - before_reserved_byte].copy_from_slice(&ip[before_reserved_byte..]);
        }
        Some(Ipv6Addr::from(result))
    }
}

fn global_ipv4(address: Ipv4Addr) -> bool {
    !matches!(
        address.octets(),
        [0 | 10 | 127 | 224..=255, ..]
            | [100, 64..=127, ..]
            | [169, 254, ..]
            | [172, 16..=31, ..]
            | [192, 0, 0 | 2, _]
            | [192, 168, ..]
            | [192, 88, 99, _]
            | [198, 18 | 19, ..]
            | [198, 51, 100, _]
            | [203, 0, 113, _]
    )
}

// Expand names before re-encoding: compression offsets are relative to the source message.
fn name(packet: &[u8], mut at: usize) -> Option<(Vec<u8>, usize)> {
    let mut expanded = Vec::new();
    let mut next = None;
    for _ in 0..128 {
        let length = *packet.get(at)? as usize;
        if length & 0xc0 == 0xc0 {
            let target = ((length & 0x3f) << 8) | usize::from(*packet.get(at + 1)?);
            if target < 12 || target >= at {
                return None;
            }
            next.get_or_insert(at + 2);
            at = target;
            continue;
        }
        if length > 63 || expanded.len() + length >= 255 {
            return None;
        }
        expanded.extend_from_slice(packet.get(at..at + 1 + length)?);
        at += 1 + length;
        if length == 0 {
            return Some((expanded, next.unwrap_or(at)));
        }
    }
    None
}

struct Record {
    owner: Vec<u8>,
    kind: u16,
    class: u16,
    ttl: u32,
    start: usize,
    end: usize,
}

fn records(packet: &[u8], start: usize, count: u16) -> Option<(Vec<Record>, usize)> {
    let mut offset = start;
    let mut records = Vec::new();
    for _ in 0..count {
        let (owner, header) = name(packet, offset)?;
        let start = header + 10;
        let end = start + usize::from(number(packet, header + 8)?);
        packet.get(start..end)?;
        records.push(Record {
            owner,
            kind: number(packet, header)?,
            class: number(packet, header + 2)?,
            ttl: u32::from_be_bytes(packet.get(header + 4..header + 8)?.try_into().ok()?),
            start,
            end,
        });
        offset = end;
    }
    Some((records, offset))
}

fn sections(reply: &[u8]) -> Option<(Vec<Record>, Vec<Record>)> {
    // Decline synthesis for truncation, nonzero RCODE, authenticated data,
    // or DNSSEC evidence that this forwarding resolver cannot validate itself.
    if reply.get(2)? & 2 != 0 || reply.get(3)? & 0x2f != 0 {
        return None;
    }
    let (answer, at) = records(reply, question_end(reply)?, number(reply, 6)?)?;
    let (authority, at) = records(reply, at, number(reply, 8)?)?;
    let (additional, _) = records(reply, at, number(reply, 10)?)?;
    if answer
        .iter()
        .chain(&authority)
        .any(|rr| matches!(rr.kind, 39 | 43 | 46 | 47 | 48 | 50))
        || additional
            .iter()
            .any(|rr| rr.kind == 41 && rr.ttl >> 24 != 0)
    {
        return None;
    }
    Some((answer, authority))
}

pub fn eligible(query: &[u8]) -> bool {
    query.get(3).is_some_and(|flags| flags & 0x30 == 0)
        && super::question_type(query) == Some(28)
        && question_end(query).and_then(|end| number(query, end - 2)) == Some(1)
        && (number(query, 10) == Some(0) || super::simple_edns_payload(query).is_some())
}

struct AliasChain<'a> {
    records: Vec<(&'a Record, Vec<u8>)>,
    canonical: Vec<u8>,
}

fn alias_chain<'a>(answer: &'a [Record], packet: &[u8], queried: &[u8]) -> Option<AliasChain<'a>> {
    let mut canonical = queried.to_vec();
    let mut aliases: Vec<(&Record, Vec<u8>)> = Vec::new();
    for _ in 0..16 {
        let mut matches = answer.iter().filter(|rr| {
            rr.class == 1 && rr.kind == 5 && rr.owner.eq_ignore_ascii_case(&canonical)
        });
        let Some(alias) = matches.next() else {
            return Some(AliasChain {
                records: aliases,
                canonical,
            });
        };
        let (target, end) = name(packet, alias.start)?;
        if end != alias.end
            || matches.next().is_some()
            || target.eq_ignore_ascii_case(queried)
            || aliases
                .iter()
                .any(|(_, previous)| previous.eq_ignore_ascii_case(&target))
        {
            return None;
        }
        canonical = target.clone();
        aliases.push((alias, target));
    }
    None
}

pub fn a_query(query: &[u8], reply: &[u8]) -> Option<Vec<u8>> {
    if !eligible(query) {
        return None;
    }
    let (answer, authority) = sections(reply)?;
    if answer.iter().any(|rr| !matches!(rr.kind, 5))
        || authority.iter().any(|rr| rr.kind == 2) && !authority.iter().any(|rr| rr.kind == 6)
    {
        return None;
    }
    alias_chain(&answer, reply, question_name(query)?)?;
    let mut a_query = query.to_vec();
    let end = question_end(query)?;
    a_query[end - 4..end - 2].copy_from_slice(&1u16.to_be_bytes());
    Some(a_query)
}

fn negative_ttl(reply: &[u8], authorities: &[Record]) -> u32 {
    authorities
        .iter()
        .filter(|rr| rr.kind == 6 && rr.class == 1)
        .filter_map(|rr| {
            let (_, second) = name(reply, rr.start)?;
            let (_, rest) = name(reply, second)?;
            if rest + 20 != rr.end {
                return Some(0);
            }
            let minimum = u32::from_be_bytes(reply.get(rest + 16..rr.end)?.try_into().ok()?);
            Some(rr.ttl.min(minimum))
        })
        .min()
        .unwrap_or(600)
}

fn push_record(reply: &mut Vec<u8>, owner: &[u8], kind: u16, ttl: u32, data: &[u8]) {
    reply.extend_from_slice(owner);
    reply.extend_from_slice(&kind.to_be_bytes());
    reply.extend_from_slice(&1u16.to_be_bytes());
    reply.extend_from_slice(&ttl.to_be_bytes());
    reply.extend_from_slice(&(data.len() as u16).to_be_bytes());
    reply.extend_from_slice(data);
}

pub fn answer(
    query: &[u8],
    negative: &[u8],
    a_query: &[u8],
    a_reply: &[u8],
    prefix: Dns64Prefix,
) -> Option<Vec<u8>> {
    if !matching_reply(a_query, a_reply) {
        return None;
    }
    let (records, _) = sections(a_reply)?;
    let (negative_records, authorities) = sections(negative)?;
    let question = question_name(query)?;
    let AliasChain {
        records: aliases,
        canonical,
    } = alias_chain(&records, a_reply, question)?;
    let negative_aliases = alias_chain(&negative_records, negative, question)?.records;
    if aliases.len() < negative_aliases.len()
        || !aliases
            .iter()
            .zip(&negative_aliases)
            .all(|((_, a), (_, b))| a.eq_ignore_ascii_case(b))
    {
        return None;
    }
    let max_ttl = negative_ttl(negative, &authorities);
    let mut reply = error_reply(query, 0);
    for (record, target) in &aliases {
        push_record(
            &mut reply,
            &record.owner,
            5,
            record.ttl.min(max_ttl),
            target,
        );
    }
    let mut count = 0u16;
    for record in records
        .iter()
        .filter(|rr| rr.kind == 1 && rr.class == 1 && rr.owner.eq_ignore_ascii_case(&canonical))
    {
        let ip = Ipv4Addr::from(<[u8; 4]>::try_from(&a_reply[record.start..record.end]).ok()?);
        if let Some(ip) = prefix.embed(ip) {
            push_record(
                &mut reply,
                &record.owner,
                28,
                record.ttl.min(max_ttl),
                &ip.octets(),
            );
            count += 1;
        }
    }
    if count == 0 || reply.len() > crate::MAX_PACKET - 11 {
        return None;
    }
    reply[6..8].copy_from_slice(&(count + aliases.len() as u16).to_be_bytes());
    Some(reply)
}

pub fn address_fields(query: &[u8], reply: &[u8]) -> Option<Vec<(std::net::IpAddr, usize, u32)>> {
    let kind = super::question_type(query)?;
    if !matches!(kind, 1 | 28)
        || reply.get(2)? & 2 != 0
        || reply.get(3)? & 15 != 0
        || !matching_reply(query, reply)
    {
        return None;
    }
    let (answers, _) = records(reply, question_end(reply)?, number(reply, 6)?)?;
    let chain = alias_chain(&answers, reply, question_name(query)?)?;
    let chain_ttl = chain
        .records
        .iter()
        .map(|(rr, _)| rr.ttl)
        .min()
        .unwrap_or(u32::MAX);
    answers
        .iter()
        .filter(|rr| {
            rr.kind == kind && rr.class == 1 && rr.owner.eq_ignore_ascii_case(&chain.canonical)
        })
        .map(|rr| {
            let address = if kind == 1 {
                std::net::IpAddr::from(<[u8; 4]>::try_from(&reply[rr.start..rr.end]).ok()?)
            } else {
                std::net::IpAddr::from(<[u8; 16]>::try_from(&reply[rr.start..rr.end]).ok()?)
            };
            Some((address, rr.start, rr.ttl.min(chain_ttl)))
        })
        .collect()
}

pub fn address_answers(query: &[u8], reply: &[u8]) -> Option<Vec<(std::net::IpAddr, u32)>> {
    Some(
        address_fields(query, reply)?
            .into_iter()
            .take(8)
            .map(|(address, _, ttl)| (address, ttl))
            .collect(),
    )
}

pub fn can_rewrite_address(query: &[u8], reply: &[u8]) -> bool {
    query[3] & 0x30 == 0
        && !super::edns_meta(query).is_some_and(|(_, do_bit)| do_bit)
        && sections(reply).is_some()
}

use super::{number, question_end, question_type, skip_name, valid_query};
use crate::policy::Network;
use std::borrow::Cow;
use std::net::IpAddr;

const CODE: u16 = 8;
const OPT_HEAD: usize = 11;

fn valid_subnet(data: &[u8], query: bool) -> bool {
    let width = match number(data, 0) {
        Some(1) => 32,
        Some(2) => 128,
        _ => return false,
    };
    let (Some(&source), Some(&scope)) = (data.get(2), data.get(3)) else {
        return false;
    };
    let n = usize::from(source).div_ceil(8);
    source <= width
        && scope <= width
        && (!query || scope == 0)
        && data.len() == 4 + n
        && (source % 8 == 0 || data[3 + n] & (u8::MAX >> (source % 8)) == 0)
}

fn filter_options(data: &[u8], query: bool) -> Option<(Vec<u8>, Option<&[u8]>)> {
    let mut at = 0;
    let mut subnet = None;
    let mut remainder = Vec::new();
    while at < data.len() {
        let code = number(data, at)?;
        let end = at + 4 + usize::from(number(data, at + 2)?);
        if code == CODE {
            let item = data.get(at + 4..end)?;
            if subnet.is_some() || !valid_subnet(item, query) {
                return None;
            }
            subnet = Some(item);
        } else {
            remainder.extend_from_slice(data.get(at..end)?);
        }
        at = end;
    }
    Some((remainder, subnet))
}

pub fn prepare(query: &[u8], networks: [Option<Network>; 2]) -> Option<Cow<'_, [u8]>> {
    let question = question_end(query)?;
    let has_opt = number(query, 10)? == 1;
    let preferred = usize::from(question_type(query)? == 28);
    let network = networks[preferred].or(networks[1 - preferred]);
    if !has_opt && network.is_none() {
        return Some(Cow::Borrowed(query));
    }
    let opt = if has_opt {
        // The EDNS owner must be the root.
        if *query.get(question)? != 0 {
            return None;
        }
        Some(question + OPT_HEAD)
    } else {
        None
    };
    let (mut options, client_subnet) = if let Some(at) = opt {
        filter_options(query.get(at..)?, true)?
    } else {
        (Vec::new(), None)
    };
    if client_subnet.is_none() && network.is_none() {
        return Some(Cow::Borrowed(query));
    }
    // Never use incoming client ECS as identity or forward the supplied prefix.
    // A client that supplied ECS also opts out of any locally configured prefix.
    if let Some(network) = network.filter(|_| client_subnet.is_none()) {
        let (address, bits) = network.prefix();
        let size = usize::from(bits).div_ceil(8);
        let mut bytes = [0; 16];
        let family: u16 = match address {
            IpAddr::V4(address) => {
                bytes[..4].copy_from_slice(&address.octets());
                1
            }
            IpAddr::V6(address) => {
                bytes = address.octets();
                2
            }
        };
        options.extend(CODE.to_be_bytes());
        options.extend(((4 + size) as u16).to_be_bytes());
        options.extend(family.to_be_bytes());
        options.extend([bits, 0]);
        options.extend_from_slice(&bytes[..size]);
    }
    let mut expanded = query[..opt.unwrap_or(question)].to_vec();
    if opt.is_none() {
        expanded[11] = 1;
        expanded.extend([0, 0, 41, 4, 208, 0, 0, 0, 0, 0, 0]);
    }
    expanded[question + 9..question + 11].copy_from_slice(&(options.len() as u16).to_be_bytes());
    expanded.extend(options);
    if !valid_query(&expanded) {
        return None;
    }
    Some(Cow::Owned(expanded))
}

pub fn sanitize_query_options(query: &[u8]) -> bool {
    if number(query, 10) != Some(1) {
        return true;
    }
    question_end(query).is_some_and(|at| {
        query.get(at) == Some(&0)
            && query
                .get(at + OPT_HEAD..)
                .is_some_and(|opts| filter_options(opts, true).is_some())
    })
}

pub fn clean_reply(query: &[u8], forwarded: &[u8], mut reply: Vec<u8>) -> Option<Vec<u8>> {
    let other = usize::from(number(&reply, 10)?);
    if other == 0 {
        return Some(reply);
    }
    let mut offset = question_end(&reply)?;
    let before_opt = usize::from(number(&reply, 6)?) + usize::from(number(&reply, 8)?);
    if before_opt + other > 256 {
        return None;
    }
    let drop_opt = number(query, 10)? == 0 && number(forwarded, 10)? == 1;
    let mut seen = false;
    for index in 0..before_opt + other {
        let header = skip_name(&reply, offset)?;
        let end = header + 10 + usize::from(number(&reply, header + 8)?);
        if number(&reply, header)? == 41 {
            if seen || index < before_opt || reply.get(offset)? != &0 {
                return None;
            }
            seen = true;
            let (options, echoed) = filter_options(reply.get(header + 10..end)?, false)?;
            if drop_opt || echoed.is_some() {
                // Compact only the final record to preserve all compression offsets.
                if end != reply.len() || index + 1 != before_opt + other {
                    return None;
                }
                if let Some(echoed) = echoed {
                    if number(forwarded, 10) == Some(1) {
                        let sent_at = question_end(forwarded)? + OPT_HEAD;
                        let (_, sent) = filter_options(forwarded.get(sent_at..)?, true)?;
                        if let Some(sent) = sent {
                            if echoed[..3] != sent[..3] || echoed[4..] != sent[4..] {
                                return None;
                            }
                        }
                    }
                }
                if drop_opt {
                    let additional = number(&reply, 10)? - 1;
                    if reply[header + 4] != 0 {
                        return None;
                    }
                    reply[10..12].copy_from_slice(&additional.to_be_bytes());
                    reply.truncate(offset);
                } else {
                    reply[header + 8..header + 10]
                        .copy_from_slice(&(options.len() as u16).to_be_bytes());
                    reply.truncate(header + 10);
                    reply.extend(options);
                }
                return Some(reply);
            }
        }
        offset = end;
    }
    Some(reply)
}

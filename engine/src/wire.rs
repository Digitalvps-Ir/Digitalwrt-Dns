//! Minimal DNS wire validation. No DNS records are synthesized or rewritten except TTLs.
use std::net::IpAddr;

fn number(packet: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(packet.get(at..at + 2)?.try_into().ok()?))
}

fn question_end(packet: &[u8]) -> Option<usize> {
    let mut at = 12;
    let mut labels = 0;
    loop {
        let length = *packet.get(at)? as usize;
        at += 1;
        if length == 0 {
            break;
        }
        if length > 63 || labels >= 127 {
            return None;
        }
        at = at.checked_add(length)?;
        packet.get(..at)?;
        labels += 1;
    }
    packet.get(at..at + 4)?;
    Some(at + 4)
}

fn skip_name(packet: &[u8], mut at: usize) -> Option<usize> {
    let mut labels = 0;
    loop {
        let length = *packet.get(at)?;
        if length & 0xc0 == 0xc0 {
            let target = ((length as usize & 0x3f) << 8) | *packet.get(at + 1)? as usize;
            if target >= at || target < 12 {
                return None;
            }
            return Some(at + 2);
        }
        if length & 0xc0 != 0 || labels >= 127 {
            return None;
        }
        at += 1;
        if length == 0 {
            return Some(at);
        }
        at = at.checked_add(length as usize)?;
        packet.get(..at)?;
        labels += 1;
    }
}

pub fn valid_query(query: &[u8]) -> bool {
    if query.len() < 17
        || query.len() > 4096
        || query[2] & 0xf8 != 0
        || number(query, 4) != Some(1)
        || number(query, 6) != Some(0)
        || number(query, 8) != Some(0)
    {
        return false;
    }
    let Some(mut at) = question_end(query) else {
        return false;
    };
    let Some(additional) = number(query, 10) else {
        return false;
    };
    if additional > 1 {
        return false;
    }
    if additional == 1 {
        let Some(next) = skip_name(query, at) else {
            return false;
        };
        at = next;
        if number(query, at) != Some(41) || query.get(at + 8..at + 10).is_none() {
            return false;
        }
        let Some(data_len) = number(query, at + 8) else {
            return false;
        };
        at += 10 + data_len as usize;
    }
    at == query.len()
}

pub fn question_name(query: &[u8]) -> Option<&[u8]> {
    let end = question_end(query)?;
    query.get(12..end - 4)
}

pub fn address_reply(query: &[u8], address: IpAddr) -> Vec<u8> {
    let Some(end) = question_end(query) else {
        return error_reply(query, 1);
    };
    let (Some(kind), Some(class)) = (number(query, end - 4), number(query, end - 2)) else {
        return error_reply(query, 1);
    };
    let mut reply = error_reply(query, 0);
    if class != 1 {
        return reply;
    }
    let octets: Vec<u8> = match (kind, address) {
        (1, IpAddr::V4(ip)) => ip.octets().to_vec(),
        (28, IpAddr::V6(ip)) => ip.octets().to_vec(),
        _ => return reply,
    };
    reply[7] = 1;
    reply.extend_from_slice(&[0xc0, 0x0c]);
    reply.extend_from_slice(&kind.to_be_bytes());
    reply.extend_from_slice(&1u16.to_be_bytes());
    reply.extend_from_slice(&60u32.to_be_bytes());
    reply.extend_from_slice(&(octets.len() as u16).to_be_bytes());
    reply.extend_from_slice(&octets);
    reply
}

pub fn matching_reply(query: &[u8], reply: &[u8]) -> bool {
    let (Some(q_end), Some(r_end)) = (question_end(query), question_end(reply)) else {
        return false;
    };
    reply.len() >= 12
        && reply[2] & 0x80 != 0
        && reply[2] & 0x78 == 0
        && number(reply, 4) == Some(1)
        && reply.get(..2) == query.get(..2)
        && q_end == r_end
        && question_name(query)
            .zip(question_name(reply))
            .is_some_and(|(requested, returned)| requested.eq_ignore_ascii_case(returned))
        && query.get(q_end - 4..q_end) == reply.get(r_end - 4..r_end)
        && valid_reply_records(reply, r_end)
}

fn valid_reply_records(reply: &[u8], mut at: usize) -> bool {
    let counts = [number(reply, 6), number(reply, 8), number(reply, 10)];
    let Some(total) = counts
        .into_iter()
        .try_fold(0usize, |sum, value| sum.checked_add(value? as usize))
    else {
        return false;
    };
    if total > 256 {
        return false;
    }
    for _ in 0..total {
        let Some(next) = skip_name(reply, at) else {
            return false;
        };
        at = next;
        let Some(data_len) = number(reply, at + 8) else {
            return false;
        };
        let Some(end) = at.checked_add(10 + data_len as usize) else {
            return false;
        };
        if reply.get(..end).is_none() {
            return false;
        }
        at = end;
    }
    at == reply.len()
}

pub fn udp_limit(query: &[u8]) -> usize {
    let Some(at) = question_end(query) else {
        return 512;
    };
    if number(query, 10) == Some(1) && number(query, at + 1) == Some(41) {
        number(query, at + 3).unwrap_or(512).clamp(512, 4096) as usize
    } else {
        512
    }
}

pub fn error_reply(query: &[u8], code: u8) -> Vec<u8> {
    let end = question_end(query)
        .filter(|&n| n <= query.len())
        .unwrap_or(12);
    let mut reply = vec![0; end.max(12)];
    if query.len() >= 2 {
        reply[..2].copy_from_slice(&query[..2]);
    }
    reply[2] = 0x80 | (query.get(2).copied().unwrap_or(0) & 1);
    reply[3] = 0x80 | code;
    if end > 12 {
        reply[4..6].copy_from_slice(&1u16.to_be_bytes());
        reply[12..end].copy_from_slice(&query[12..end]);
    }
    reply
}

pub fn truncated_reply(query: &[u8]) -> Vec<u8> {
    let mut reply = error_reply(query, 0);
    reply[2] |= 0x02;
    ensure_opt(query, reply)
}

pub fn cache_key(query: &[u8]) -> Option<Vec<u8>> {
    if !valid_query(query) || (number(query, 10) != Some(0) && simple_edns_payload(query).is_none())
    {
        return None;
    }
    Some(query[2..].to_vec())
}

fn edns_meta(query: &[u8]) -> Option<(u16, bool)> {
    if !valid_query(query) || number(query, 10) != Some(1) {
        return None;
    }
    let at = question_end(query)?;
    if query.get(at) != Some(&0)
        || number(query, at + 1) != Some(41)
        || query.get(at + 5..at + 7)? != [0, 0]
    {
        return None;
    }
    Some((
        number(query, at + 3)?.clamp(512, 4096),
        query.get(at + 7)? & 0x80 != 0,
    ))
}

fn simple_edns_payload(query: &[u8]) -> Option<u16> {
    let (payload, do_bit) = edns_meta(query)?;
    let at = question_end(query)?;
    if do_bit
        || query.get(at + 7) != Some(&0)
        || query.get(at + 8) != Some(&0)
        || number(query, at + 9) != Some(0)
    {
        return None;
    }
    Some(payload)
}

pub fn ensure_opt(query: &[u8], mut reply: Vec<u8>) -> Vec<u8> {
    if let Some((payload, do_bit)) = edns_meta(query) {
        if number(&reply, 10) == Some(0) {
            reply[11] = 1;
            reply.extend_from_slice(&[0, 0, 41]);
            reply.extend_from_slice(&payload.to_be_bytes());
            reply.extend_from_slice(&[0, 0, u8::from(do_bit) << 7, 0, 0, 0]);
        }
    }
    reply
}

pub fn cacheable_reply(query: &[u8], reply: &[u8]) -> Option<(u32, Vec<usize>, usize)> {
    if !matching_reply(query, reply)
        || reply[2] & 0x02 != 0
        || reply[3] & 0x0f != 0
        || number(reply, 6)? == 0
    {
        return None;
    }
    let mut at = question_end(reply)?;
    let mut ttl = u32::MAX;
    let mut offsets = Vec::new();
    let records = number(reply, 6)? as usize + number(reply, 8)? as usize;
    if records > 128 {
        return None;
    }
    for _ in 0..records {
        at = skip_name(reply, at)?;
        let kind = number(reply, at)?;
        if kind == 41 {
            return None;
        }
        let offset = at + 4;
        let value = u32::from_be_bytes(reply.get(offset..offset + 4)?.try_into().ok()?);
        let data_len = number(reply, at + 8)? as usize;
        at = at.checked_add(10 + data_len)?;
        reply.get(..at)?;
        ttl = ttl.min(value);
        offsets.push(offset);
    }
    let end = match number(reply, 10)? {
        0 if at == reply.len() => at,
        1 if simple_edns_payload(query).is_some()
            && reply.get(at) == Some(&0)
            && number(reply, at + 1) == Some(41)
            && reply.get(at + 5..at + 9)? == [0, 0, 0, 0]
            && number(reply, at + 9) == Some(0)
            && reply.len() == at + 11 =>
        {
            at
        }
        _ => return None,
    };
    if ttl == 0 || ttl == u32::MAX {
        None
    } else {
        Some((ttl.min(86_400), offsets, end))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn query() -> Vec<u8> {
        let mut q = vec![0x12, 0x34, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0];
        q.extend_from_slice(&[7]);
        q.extend_from_slice(b"example");
        q.extend_from_slice(&[3]);
        q.extend_from_slice(b"com");
        q.extend_from_slice(&[0, 0, 1, 0, 1]);
        q
    }

    fn answer(ttl: u32) -> Vec<u8> {
        let mut r = query();
        r[2] = 0x81;
        r[3] = 0x80;
        r[7] = 1;
        r.extend_from_slice(&[0xc0, 0x0c, 0, 1, 0, 1]);
        r.extend_from_slice(&ttl.to_be_bytes());
        r.extend_from_slice(&[0, 4, 192, 0, 2, 1]);
        r
    }

    #[test]
    fn query_and_reply_validate() {
        let q = query();
        let r = answer(60);
        assert!(valid_query(&q));
        assert!(matching_reply(&q, &r));
        assert_eq!(cacheable_reply(&q, &r).unwrap().0, 60);
        let mut forged = r.clone();
        forged[13] = b'X';
        assert!(!matching_reply(&q, &forged));
        let mut case_changed = r.clone();
        case_changed[13] = b'E';
        assert!(matching_reply(&q, &case_changed));
    }

    #[test]
    fn malformed_and_negative_are_not_cached() {
        let q = query();
        assert!(!valid_query(&q[..15]));
        assert!(cacheable_reply(&q, &answer(0)).is_none());
        let mut negative = answer(60);
        negative[3] = 0x83;
        assert!(cacheable_reply(&q, &negative).is_none());
        assert_eq!(error_reply(&q, 2)[3] & 0x0f, 2);
        let mut truncated = answer(60);
        truncated.pop();
        assert!(!matching_reply(&q, &truncated));
    }

    #[test]
    fn basic_edns_can_cache_dnssec_bypasses() {
        let mut q = query();
        q[11] = 1;
        q.extend_from_slice(&[0, 0, 41, 0x10, 0, 0, 0, 0, 0, 0, 0]);
        assert!(valid_query(&q));
        assert_eq!(udp_limit(&q), 4096);
        assert!(cache_key(&q).is_some());
        let mut reply = answer(60);
        reply[..2].copy_from_slice(&q[..2]);
        reply = ensure_opt(&q, reply);
        assert_eq!(number(&reply, 10), Some(1));
        assert_eq!(cacheable_reply(&q, &reply).unwrap().2, reply.len() - 11);
        let do_offset = q.len() - 4;
        q[do_offset] = 0x80; // DNSSEC DO: forward, never cache.
        assert!(cache_key(&q).is_none());
    }

    #[test]
    fn local_address_reply() {
        let q = query();
        let reply = address_reply(&q, "192.0.2.7".parse().unwrap());
        assert!(matching_reply(&q, &reply));
        assert_eq!(&reply[reply.len() - 4..], &[192, 0, 2, 7]);
        assert_eq!(number(&reply, 6), Some(1));
    }

    #[test]
    fn edns_with_options_gets_fresh_opt_for_local_answer() {
        let mut q = query();
        q[11] = 1;
        q.extend_from_slice(&[0, 0, 41, 4, 208, 0, 0, 0, 0, 0, 4, 0, 1, 0, 0]);
        assert!(valid_query(&q));
        assert!(cache_key(&q).is_none());
        let reply = ensure_opt(&q, address_reply(&q, "192.0.2.7".parse().unwrap()));
        assert_eq!(number(&reply, 10), Some(1));
        assert_eq!(
            &reply[reply.len() - 11..],
            &[0, 0, 41, 4, 208, 0, 0, 0, 0, 0, 0]
        );
    }

    #[test]
    fn malformed_packets_do_not_panic() {
        let valid = query();
        let mut seed = 0x5eed_1234u32;
        for size in 0..512 {
            let mut packet = vec![0; size];
            for byte in &mut packet {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                *byte = seed as u8;
            }
            let _ = valid_query(&packet);
            let _ = question_name(&packet);
            let _ = matching_reply(&valid, &packet);
            let _ = cache_key(&packet);
            let _ = error_reply(&packet, 1);
            let _ = truncated_reply(&packet);
            let _ = cacheable_reply(&valid, &packet);
        }
    }
}

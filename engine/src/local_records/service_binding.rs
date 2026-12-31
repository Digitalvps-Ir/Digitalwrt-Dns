use base64::{engine::general_purpose, Engine as _};
use std::collections::BTreeMap;
use std::net::{Ipv4Addr, Ipv6Addr};
use std::str::FromStr;

const MAX_RDATA: usize = 2048;

fn key(name: &str) -> Result<u16, String> {
    let code = match name {
        "mandatory" => 0,
        "alpn" => 1,
        "no-default-alpn" => 2,
        "port" => 3,
        "ipv4hint" => 4,
        "ech" => 5,
        "ipv6hint" => 6,
        _ => name
            .strip_prefix("key")
            .and_then(|code| code.parse::<u16>().ok())
            .filter(|code| (7..65535).contains(code))
            .ok_or("unknown service binding parameter (use keyNN for new keys)")?,
    };
    Ok(code)
}

fn ip_hints<T: FromStr, const N: usize>(
    value: &str,
    octets: impl Fn(T) -> [u8; N],
) -> Result<Vec<u8>, String> {
    let mut encoded = Vec::new();
    for token in value.split(',') {
        encoded.extend(octets(token.parse().map_err(|_| "invalid IP hint")?));
    }
    Ok(encoded)
}

fn encode_param(code: u16, value: &str) -> Result<Vec<u8>, String> {
    match code {
        0 => {
            let mut keys = value.split(',').map(key).collect::<Result<Vec<_>, _>>()?;
            keys.sort_unstable();
            if keys.first() == Some(&0) || keys.windows(2).any(|pair| pair[0] == pair[1]) {
                return Err("mandatory cannot list itself or duplicate a key".into());
            }
            Ok(keys.into_iter().flat_map(u16::to_be_bytes).collect())
        }
        1 => {
            let mut encoded = Vec::new();
            for id in value.split(',') {
                if id.is_empty()
                    || id.len() > 255
                    || !id.bytes().all(|byte| byte.is_ascii_graphic())
                {
                    return Err("alpn requires comma-separated protocol identifiers".into());
                }
                encoded.push(id.len() as u8);
                encoded.extend(id.as_bytes());
            }
            Ok(encoded)
        }
        2 if value.is_empty() => Ok(Vec::new()),
        2 => Err("no-default-alpn takes no value".into()),
        3 => Ok(value
            .parse::<u16>()
            .ok()
            .filter(|port| *port > 0)
            .ok_or("service binding port must be 1..65535")?
            .to_be_bytes()
            .into()),
        4 => ip_hints(value, |ip: Ipv4Addr| ip.octets()),
        5 => general_purpose::STANDARD
            .decode(value)
            .or_else(|_| general_purpose::STANDARD_NO_PAD.decode(value))
            .ok()
            .filter(|bytes| !bytes.is_empty())
            .ok_or_else(|| "ech requires a base64-encoded ECHConfigList".into()),
        6 => ip_hints(value, |ip: Ipv6Addr| ip.octets()),
        _ => {
            if !value.len().is_multiple_of(2) || !value.bytes().all(|byte| byte.is_ascii_hexdigit())
            {
                return Err("keyNN requires a hexadecimal value with complete bytes".into());
            }
            (0..value.len())
                .step_by(2)
                .map(|index| {
                    u8::from_str_radix(&value[index..index + 2], 16)
                        .map_err(|_| "invalid hexadecimal".into())
                })
                .collect()
        }
    }
}

pub fn encode(data: &str) -> Result<Vec<u8>, String> {
    if data.len() > 4096 {
        return Err("service binding input exceeds 4096 bytes".into());
    }
    let mut fields = data.split(';');
    let (priority, target) = fields
        .next()
        .and_then(|header| header.split_once(','))
        .ok_or("service binding requires priority,target")?;
    let priority: u16 = priority
        .parse()
        .map_err(|_| "invalid service binding priority")?;
    let mut encoded = priority.to_be_bytes().to_vec();
    encoded.extend(super::exact_name(target)?);
    let mut params = BTreeMap::new();
    for field in fields {
        if priority == 0 {
            return Err("AliasMode service bindings cannot specify parameters".into());
        }
        let (name, value) = field.split_once('=').unwrap_or((field, ""));
        let code = key(name)?;
        if params.insert(code, encode_param(code, value)?).is_some() {
            return Err("duplicate service binding parameter".into());
        }
    }
    if params.contains_key(&2) && !params.contains_key(&1) {
        return Err("no-default-alpn requires alpn".into());
    }
    if params.get(&0).is_some_and(|required| {
        required
            .as_chunks::<2>()
            .0
            .iter()
            .any(|pair| !params.contains_key(&u16::from_be_bytes(*pair)))
    }) {
        return Err("a mandatory service binding parameter is missing".into());
    }
    for (code, value) in params {
        if encoded.len() + 4 + value.len() > MAX_RDATA {
            return Err("service binding record exceeds 2048 wire bytes".into());
        }
        encoded.extend(code.to_be_bytes());
        encoded.extend((value.len() as u16).to_be_bytes());
        encoded.extend(value);
    }
    Ok(encoded)
}

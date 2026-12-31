mod service_binding;

use crate::wire;
use std::borrow::Cow;
use std::collections::HashMap;

const TXT: u16 = 16;
const SRV: u16 = 33;
const SVCB: u16 = 64;
const HTTPS: u16 = 65;
const MAX_TXT_BYTES: usize = 1024;
const MAX_RECORDS: usize = 1024;
const MAX_RRSET: usize = 16;

#[derive(Clone, Default)]
pub struct LocalRecords {
    names: HashMap<Vec<u8>, RecordSets>,
    count: usize,
}

#[derive(Clone, Default)]
struct RecordSets {
    txt: Vec<Vec<u8>>,
    srv: Vec<Vec<u8>>,
    svcb: Vec<Vec<u8>>,
    https: Vec<Vec<u8>>,
}

impl RecordSets {
    fn get(&self, kind: u16) -> Option<&[Vec<u8>]> {
        match kind {
            TXT => Some(&self.txt),
            SRV => Some(&self.srv),
            SVCB => Some(&self.svcb),
            HTTPS => Some(&self.https),
            _ => None,
        }
    }
}

impl LocalRecords {
    pub fn add_service_binding(&mut self, value: &str, https: bool) -> Result<(), String> {
        let (owner, data) = value
            .split_once('=')
            .ok_or("service binding requires owner=priority,target")?;
        self.add(
            exact_name(owner)?,
            if https { HTTPS } else { SVCB },
            service_binding::encode(data)?,
        )
    }
    pub fn add_txt(&mut self, value: &str) -> Result<(), String> {
        let (owner, mut content) = value.split_once('=').ok_or("TXT requires owner=text")?;
        if content.len() > MAX_TXT_BYTES || content.chars().any(char::is_control) {
            return Err("TXT requires at most 1024 UTF-8 bytes without control characters".into());
        }
        let owner = exact_name(owner)?;
        let mut rdata = Vec::new();
        loop {
            let mut end = content.len().min(255);
            while !content.is_char_boundary(end) {
                end -= 1;
            }
            rdata.push(end as u8);
            rdata.extend_from_slice(&content.as_bytes()[..end]);
            content = &content[end..];
            if content.is_empty() {
                break;
            }
        }
        self.add(owner, TXT, rdata)
    }

    pub fn add_srv(&mut self, value: &str) -> Result<(), String> {
        let (owner, data) = value
            .split_once('=')
            .ok_or("SRV requires owner=priority,weight,port,target")?;
        let owner = exact_name(owner)?;
        let mut fields = data.split(',');
        let mut rdata = Vec::new();
        for field in ["priority", "weight", "port"] {
            let number: u16 = fields
                .next()
                .filter(|value| {
                    !value.is_empty() && value.bytes().all(|byte| byte.is_ascii_digit())
                })
                .and_then(|value| value.parse().ok())
                .ok_or_else(|| format!("SRV {field} must be 0..65535"))?;
            rdata.extend(number.to_be_bytes());
        }
        let target = exact_name(fields.next().ok_or("SRV target is required")?)?;
        if fields.next().is_some() {
            return Err("SRV requires exactly four values".into());
        }
        // The SRV target is encoded as a full DNS name, without compression.
        rdata.extend(target);
        self.add(owner, SRV, rdata)
    }

    fn add(&mut self, owner: Vec<u8>, kind: u16, rdata: Vec<u8>) -> Result<(), String> {
        let sets = self.names.entry(owner).or_default();
        let records = match kind {
            TXT => &mut sets.txt,
            SRV => &mut sets.srv,
            SVCB => &mut sets.svcb,
            HTTPS => &mut sets.https,
            _ => return Err("invalid local record type".into()),
        };
        if records.contains(&rdata) {
            return Ok(());
        }
        // A root target denotes an unavailable service and must stand alone.
        if kind == SRV && !records.is_empty() && (rdata.len() == 7 || records[0].len() == 7) {
            return Err("an unavailable SRV target cannot be combined with other targets".into());
        }
        if matches!(kind, SVCB | HTTPS)
            && !records.is_empty()
            && (rdata.starts_with(&[0, 0]) || records[0].starts_with(&[0, 0]))
        {
            return Err("AliasMode must stand alone in its service binding record set".into());
        }
        if records.len() >= MAX_RRSET || self.count >= MAX_RECORDS {
            return Err("local records exceed 16 per type and owner or 1024 in total".into());
        }
        records.push(rdata);
        self.count += 1;
        Ok(())
    }

    pub fn reply(&self, query: &[u8], name: &[u8]) -> Option<Vec<u8>> {
        let kind = wire::question_type(query)?;
        if !matches!(kind, TXT | SRV | SVCB | HTTPS) {
            return None;
        }
        let name = if name.iter().any(u8::is_ascii_uppercase) {
            Cow::Owned(name.to_ascii_lowercase())
        } else {
            Cow::Borrowed(name)
        };
        let sets = self.names.get(name.as_ref())?;
        let records = sets.get(kind)?;
        wire::local_record_reply(query, kind, records)
    }
}

fn exact_name(value: &str) -> Result<Vec<u8>, String> {
    if value == "." {
        return Ok(vec![0]);
    }
    let name = value.strip_suffix('.').unwrap_or(value);
    if name.starts_with('.') || name.ends_with('.') {
        return Err("local records require an exact DNS name".into());
    }
    wire::encode_domain(name).map_err(|_| "invalid local record name".into())
}

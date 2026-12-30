use crate::{neighbors::Mac, wire, Rule, RuleAction};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::net::IpAddr;
use std::path::Path;
use std::str::FromStr;
use std::sync::Arc;

#[derive(Clone, Copy)]
pub struct Network {
    address: IpAddr,
    bits: u32,
}

impl FromStr for Network {
    type Err = &'static str;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        let (address, prefix) = match value.split_once('/') {
            Some((address, prefix)) => (address, Some(prefix)),
            None => (value, None),
        };
        let address: IpAddr = address.parse().map_err(|_| "invalid client IP")?;
        let width = if address.is_ipv4() { 32 } else { 128 };
        let bits = prefix
            .map(|prefix| prefix.parse::<u32>())
            .transpose()
            .map_err(|_| "invalid client prefix")?
            .unwrap_or(width);
        if bits > width {
            return Err("invalid client prefix width");
        }
        let network = Self { address, bits };
        if number(address) & !network.mask(width) != 0 {
            return Err("client network contains host bits");
        }
        Ok(network)
    }
}

fn number(address: IpAddr) -> u128 {
    match address {
        IpAddr::V4(address) => u32::from(address) as u128,
        IpAddr::V6(address) => u128::from(address),
    }
}

impl Network {
    fn mask(self, width: u32) -> u128 {
        if self.bits == 0 {
            0
        } else {
            (u128::MAX >> (128 - self.bits)) << (width - self.bits)
        }
    }

    pub fn prefix(self) -> (IpAddr, u8) {
        (self.address, self.bits as u8)
    }

    pub fn contains(self, address: IpAddr) -> bool {
        let address = match address {
            IpAddr::V6(ip) => ip.to_ipv4_mapped().map(IpAddr::V4).unwrap_or(address),
            _ => address,
        };
        if address.is_ipv4() != self.address.is_ipv4() {
            return false;
        }
        let mask = self.mask(if address.is_ipv4() { 32 } else { 128 });
        (number(address) ^ number(self.address)) & mask == 0
    }
}

#[derive(Clone)]
pub enum Domain {
    Name(Rule),
    Unresolved(String),
    Set(Arc<DomainList>),
}

#[derive(Clone, Default)]
pub struct DomainList {
    exact: HashSet<Vec<u8>>,
    suffix: HashSet<Vec<u8>>,
}

pub fn read_list(path: &Path) -> Result<String, String> {
    const LIMIT: u64 = 512 * 1024;
    let read = || -> std::io::Result<String> {
        let file = File::open(path)?;
        if !file.metadata()?.is_file() {
            return Err(std::io::Error::other("expected a regular file"));
        }
        let mut contents = String::new();
        file.take(LIMIT + 1).read_to_string(&mut contents)?;
        if contents.len() as u64 > LIMIT {
            return Err(std::io::Error::other("list exceeds 512 KiB"));
        }
        Ok(contents)
    };
    read().map_err(|error| format!("cannot read {}: {error}", path.display()))
}

pub fn entries(contents: &str) -> impl Iterator<Item = (usize, &str)> {
    contents.lines().enumerate().filter_map(|(index, line)| {
        let line = line.split('#').next()?.trim();
        (!line.is_empty()).then_some((index + 1, line))
    })
}

impl DomainList {
    pub fn load(path: &Path, remaining: &mut usize) -> Result<Self, String> {
        let mut list = Self::default();
        for (index, item) in entries(&read_list(path)?) {
            list.add(item, remaining)
                .map_err(|error| format!("domain list line {index}: {error}"))?;
        }
        if list.exact.is_empty() && list.suffix.is_empty() {
            return Err("domain list is empty".into());
        }
        Ok(list)
    }
    pub fn add(&mut self, item: &str, remaining: &mut usize) -> Result<(), String> {
        if *remaining == 0 {
            return Err("domain lists exceed 32768 entries in total".into());
        }
        let name = Rule::new(item, RuleAction::Block)?;
        *remaining -= 1;
        let set = if name.include_subdomains {
            &mut self.suffix
        } else {
            &mut self.exact
        };
        set.insert(name.wire_domain);
        Ok(())
    }

    pub fn merge(&mut self, other: Self) {
        self.exact.extend(other.exact);
        self.suffix.extend(other.suffix);
    }
}

pub type DomainSets = HashMap<String, Arc<DomainList>>;

impl FromStr for Domain {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        if let Some(name) = value.strip_prefix('@') {
            return group_name(name).map(Self::Unresolved);
        }
        Rule::new(value, RuleAction::Block).map(Self::Name)
    }
}

fn suffixes(mut name: &[u8]) -> impl Iterator<Item = &[u8]> {
    std::iter::from_fn(move || {
        let (&len, _) = name.split_first()?;
        let current = name;
        name = if len == 0 {
            &[]
        } else {
            name.get(1 + usize::from(len)..)?
        };
        Some(current)
    })
}

impl Domain {
    pub fn resolve(&mut self, sets: &DomainSets) -> Result<(), String> {
        if let Self::Unresolved(name) = self {
            let set = sets
                .get(name)
                .ok_or_else(|| format!("unknown domain list: {name}"))?;
            *self = Self::Set(Arc::clone(set));
        }
        Ok(())
    }

    pub fn matches(&self, name: &[u8]) -> bool {
        self.specificity(name).is_some()
    }

    fn specificity(&self, name: &[u8]) -> Option<(bool, usize)> {
        match self {
            Self::Name(rule) => {
                let target = &rule.wire_domain;
                if !rule.include_subdomains {
                    return name
                        .eq_ignore_ascii_case(target)
                        .then_some((true, target.len()));
                }
                suffixes(name)
                    .find(|suffix| suffix.eq_ignore_ascii_case(target))
                    .map(|suffix| (false, suffix.len()))
            }
            Self::Set(list) => {
                let mut lower = [0; 255];
                let key = lower.get_mut(..name.len())?;
                key.copy_from_slice(name);
                key.make_ascii_lowercase();
                if list.exact.contains(key) {
                    return Some((true, key.len()));
                }
                let matched = suffixes(key).find(|suffix| list.suffix.contains(*suffix));
                matched.map(|suffix| (false, suffix.len()))
            }
            Self::Unresolved(_) => None,
        }
    }
}

pub fn group_name(value: &str) -> Result<String, String> {
    if !value.is_empty()
        && value.len() <= 32
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
    {
        Ok(value.into())
    } else {
        Err("group name must contain 1..32 ASCII letters, digits, underscores or hyphens".into())
    }
}

#[derive(Clone)]
enum Client {
    Network(Network),
    Mac(Mac),
}

impl FromStr for Client {
    type Err = &'static str;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        if let Some(value) = value.strip_prefix("mac:") {
            return value.parse().map(Self::Mac);
        }
        value.parse().map(Self::Network)
    }
}

impl Client {
    fn specificity(&self, peer: IpAddr, actual: Option<Mac>) -> Option<u32> {
        match self {
            Self::Mac(mac) => (actual == Some(*mac)).then_some(129),
            Self::Network(net) => net.contains(peer).then_some(net.bits),
        }
    }
}

#[derive(Clone, Default)]
pub struct Routes {
    domain: Vec<(Domain, String)>,
    client: Vec<(Client, String)>,
    blocks: Vec<(Client, Domain)>,
    global_blocks: Vec<Domain>,
    addresses: Vec<(Domain, IpAddr)>,
}

impl Routes {
    pub fn add(&mut self, kind: &str, value: &str) -> Result<(), String> {
        if kind == "domain-set-block" {
            self.global_blocks.push(value.parse()?);
        } else {
            let (selector, action) = value
                .split_once('=')
                .ok_or("policy rule requires selector=value")?;
            match kind {
                "domain-group" => self.domain.push((selector.parse()?, group_name(action)?)),
                "client-group" => self.client.push((selector.parse()?, group_name(action)?)),
                "client-block" => self.blocks.push((selector.parse()?, action.parse()?)),
                "domain-set-address" => self.addresses.push((
                    selector.parse()?,
                    action
                        .parse()
                        .map_err(|_| "invalid list response address")?,
                )),
                _ => return Err("unknown policy rule".into()),
            }
        }
        if self.domain.len()
            + self.client.len()
            + self.blocks.len()
            + self.global_blocks.len()
            + self.addresses.len()
            > 1024
        {
            return Err("too many policy rules (maximum 1024)".into());
        }
        Ok(())
    }

    pub fn uses_mac(&self) -> bool {
        self.client
            .iter()
            .map(|(client, _)| client)
            .chain(self.blocks.iter().map(|(client, _)| client))
            .any(|client| matches!(client, Client::Mac(_)))
    }

    pub fn resolve_sets(&mut self, sets: &DomainSets) -> Result<(), String> {
        for domain in self
            .domain
            .iter_mut()
            .map(|(domain, _)| domain)
            .chain(self.blocks.iter_mut().map(|(_, domain)| domain))
            .chain(&mut self.global_blocks)
            .chain(self.addresses.iter_mut().map(|(domain, _)| domain))
        {
            domain.resolve(sets)?;
        }
        Ok(())
    }

    pub fn referenced_groups(&self) -> impl Iterator<Item = &str> {
        self.client
            .iter()
            .map(|(_, group)| group.as_str())
            .chain(self.domain.iter().map(|(_, group)| group.as_str()))
    }

    pub fn blocked(&self, query: &[u8], peer: IpAddr, mac: Option<Mac>) -> bool {
        wire::question_name(query).is_some_and(|name| {
            self.global_blocks.iter().any(|domain| domain.matches(name))
                || self.blocks.iter().any(|(client, domain)| {
                    client.specificity(peer, mac).is_some() && domain.matches(name)
                })
        })
    }

    pub fn address(&self, query: &[u8]) -> Option<IpAddr> {
        let name = wire::question_name(query)?;
        self.addresses
            .iter()
            .filter_map(|(domain, address)| Some((domain.specificity(name)?, *address)))
            .max_by_key(|(specificity, _)| *specificity)
            .map(|(_, address)| address)
    }

    pub fn group(&self, query: &[u8], peer: IpAddr, mac: Option<Mac>) -> &str {
        if let Some(name) = wire::question_name(query) {
            if let Some((_, group)) = self
                .domain
                .iter()
                .filter_map(|(domain, group)| Some((domain.specificity(name)?, group)))
                .max_by_key(|(specificity, _)| *specificity)
            {
                return group;
            }
        }
        self.client
            .iter()
            .filter_map(|(client, group)| Some((client.specificity(peer, mac)?, group)))
            .max_by_key(|(specificity, _)| *specificity)
            .map_or("default", |(_, group)| group)
    }
}

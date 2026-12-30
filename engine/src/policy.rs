use crate::{wire, Rule, RuleAction};
use std::net::IpAddr;
use std::str::FromStr;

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
pub struct Domain(Rule);

impl FromStr for Domain {
    type Err = String;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        Rule::new(value, RuleAction::Block).map(Self)
    }
}

impl Domain {
    pub fn matches(&self, mut name: &[u8]) -> bool {
        let target = &self.0.wire_domain;
        loop {
            if name.eq_ignore_ascii_case(target) {
                return true;
            }
            if !self.0.include_subdomains {
                return false;
            }
            let Some(&size) = name.first() else {
                return false;
            };
            if size == 0 {
                return false;
            }
            let Some(suffix) = name.get(1 + usize::from(size)..) else {
                return false;
            };
            name = suffix;
        }
    }

    fn specificity(&self) -> (bool, usize) {
        (!self.0.include_subdomains, self.0.wire_domain.len())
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

#[derive(Clone, Default)]
pub struct Routes {
    domain: Vec<(Domain, String)>,
    client: Vec<(Network, String)>,
    blocks: Vec<(Network, Domain)>,
}

impl Routes {
    pub fn add(&mut self, kind: &str, value: &str) -> Result<(), String> {
        let (selector, action) = value
            .split_once('=')
            .ok_or("policy rule requires selector=value")?;
        match kind {
            "domain-group" => self.domain.push((selector.parse()?, group_name(action)?)),
            "client-group" => self.client.push((selector.parse()?, group_name(action)?)),
            "client-block" => self.blocks.push((selector.parse()?, action.parse()?)),
            _ => return Err("unknown policy rule".into()),
        }
        if self.domain.len() + self.client.len() + self.blocks.len() > 1024 {
            return Err("too many policy rules (maximum 1024)".into());
        }
        Ok(())
    }

    pub fn referenced_groups(&self) -> impl Iterator<Item = &str> {
        self.client
            .iter()
            .map(|(_, group)| group.as_str())
            .chain(self.domain.iter().map(|(_, group)| group.as_str()))
    }

    pub fn blocked(&self, query: &[u8], peer: IpAddr) -> bool {
        wire::question_name(query).is_some_and(|name| {
            self.blocks
                .iter()
                .any(|(network, domain)| network.contains(peer) && domain.matches(name))
        })
    }

    pub fn group(&self, query: &[u8], peer: IpAddr) -> &str {
        if let Some(name) = wire::question_name(query) {
            if let Some((_, group)) = self
                .domain
                .iter()
                .rev()
                .filter(|(domain, _)| domain.matches(name))
                .max_by_key(|(domain, _)| domain.specificity())
            {
                return group;
            }
        }
        self.client
            .iter()
            .rev()
            .filter(|(network, _)| network.contains(peer))
            .max_by_key(|(network, _)| network.bits)
            .map_or("default", |(_, group)| group)
    }
}

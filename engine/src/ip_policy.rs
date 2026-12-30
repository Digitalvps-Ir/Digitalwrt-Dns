use crate::{policy::Network, wire};
use std::net::IpAddr;

#[derive(Clone, Copy)]
enum Action {
    Allow,
    Require,
    Reject,
    NxDomain,
    Alias(IpAddr),
}

#[derive(Clone, Default)]
pub struct Policy(Vec<(Network, Action)>);

pub enum Decision {
    Accept,
    Retry,
    NxDomain,
}

impl Policy {
    pub fn is_active(&self) -> bool {
        !self.0.is_empty()
    }

    pub fn add(&mut self, kind: &str, value: &str) -> Result<(), String> {
        if self.0.len() >= 4096 {
            return Err("IP filters exceed 4096 entries".into());
        }
        let (network, action) = if kind == "ip-alias" {
            let (selector, destination) = value
                .split_once('=')
                .ok_or("IP alias requires CIDR=address")?;
            let network: Network = selector.parse()?;
            let address: IpAddr = destination
                .parse()
                .map_err(|_| "invalid IP alias address")?;
            if address.is_ipv4() != network.prefix().0.is_ipv4() {
                return Err("IP alias requires matching address families".into());
            }
            (network, Action::Alias(address))
        } else {
            let action = match kind {
                "ip-allow" => Action::Allow,
                "ip-require" => Action::Require,
                "ip-deny" | "ip-ignore" => Action::Reject,
                "ip-nxdomain" => Action::NxDomain,
                _ => return Err("unknown IP policy action".into()),
            };
            (value.parse()?, action)
        };
        self.0.push((network, action));
        Ok(())
    }

    pub fn filter(&self, query: &[u8], reply: &mut [u8]) -> Decision {
        if !self.is_active()
            || !matches!(wire::question_type(query), Some(1 | 28))
            || reply[2] & 2 != 0
            || reply[3] & 15 != 0
        {
            return Decision::Accept;
        }
        let Some(addresses) = wire::answer_address_fields(query, reply) else {
            return Decision::Retry;
        };
        let mut rewrites = Vec::new();
        let mut decision = Decision::Accept;
        for (address, offset, _) in addresses {
            let mut allow = false;
            let mut restricted = false;
            let mut required_match = false;
            let mut reject = false;
            let mut nx = false;
            let mut alias = None;
            for (network, action) in &self.0 {
                let (network_address, bits) = network.prefix();
                let matches = network.contains(address);
                match action {
                    Action::Require if network_address.is_ipv4() == address.is_ipv4() => {
                        restricted = true;
                        required_match |= matches;
                    }
                    Action::Allow if matches => allow = true,
                    Action::Reject if matches => reject = true,
                    Action::NxDomain if matches => nx = true,
                    Action::Alias(target)
                        if matches && alias.is_none_or(|(prefix, _)| bits >= prefix) =>
                    {
                        alias = Some((bits, *target));
                    }
                    _ => {}
                }
            }
            if !allow {
                if nx {
                    return Decision::NxDomain;
                }
                if reject || restricted && !required_match {
                    decision = Decision::Retry;
                }
            }
            if let Some((_, alias)) = alias.filter(|(_, target)| *target != address) {
                rewrites.push((offset, alias));
            }
        }
        if !matches!(decision, Decision::Accept) || rewrites.is_empty() {
            return decision;
        }
        if !wire::can_rewrite_address(query, reply) {
            return Decision::Retry;
        }
        for (offset, address) in rewrites {
            match address {
                IpAddr::V4(address) => reply[offset..offset + 4].copy_from_slice(&address.octets()),
                IpAddr::V6(address) => {
                    reply[offset..offset + 16].copy_from_slice(&address.octets())
                }
            }
        }
        Decision::Accept
    }
}

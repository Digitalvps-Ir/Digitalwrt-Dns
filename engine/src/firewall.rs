use crate::{
    policy::{Domain, DomainSets},
    wire,
};
use std::collections::HashMap;
use std::io;
use std::net::IpAddr;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone, Eq, PartialEq, Hash)]
enum Set {
    Ip(String),
    Nft {
        family: String,
        table: String,
        set: String,
    },
}

#[derive(Clone)]
pub struct Rule {
    domain: Domain,
    ipv4: bool,
    set: Set,
}

fn identifier(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 31
        && !value.starts_with('-')
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

impl Rule {
    pub fn resolve_domains(&mut self, sets: &DomainSets) -> Result<(), String> {
        self.domain.resolve(sets)
    }

    pub fn parse(kind: &str, value: &str) -> Result<Self, String> {
        let (domain, target) = value
            .split_once('=')
            .ok_or("firewall set requires domain=target")?;
        let parts: Vec<_> = target.split(',').collect();
        let (ipv4, set) = match (kind, parts.as_slice()) {
            ("ipset", [version @ ("4" | "6"), set]) if identifier(set) => {
                (*version == "4", Set::Ip((*set).into()))
            }
            ("nftset", [version @ ("4" | "6"), family @ ("inet" | "ip" | "ip6"), table, set])
                if identifier(table)
                    && identifier(set)
                    && (*family == "inet"
                        || (*family == "ip" && *version == "4")
                        || (*family == "ip6" && *version == "6")) =>
            {
                (
                    *version == "4",
                    Set::Nft {
                        family: (*family).into(),
                        table: (*table).into(),
                        set: (*set).into(),
                    },
                )
            }
            _ => {
                return Err(
                    "invalid firewall set target; use domain=4,set or domain=4,inet,table,set"
                        .into(),
                )
            }
        };
        Ok(Self {
            domain: domain.parse()?,
            ipv4,
            set,
        })
    }
}

#[derive(Clone, Default)]
pub struct IpSetMappings(HashMap<(bool, Set), String>);

impl IpSetMappings {
    pub fn add(&mut self, value: &str) -> Result<(), String> {
        let (target, fallback) = value
            .split_once('=')
            .ok_or("ipset mapping requires IP-version,family,table,set=ipset")?;
        if !identifier(fallback) {
            return Err("invalid ipset mapping name".into());
        }
        let rule = Rule::parse("nftset", &format!("mapping.example={target}"))?;
        if self.0.len() >= 128
            || self
                .0
                .insert((rule.ipv4, rule.set), fallback.into())
                .is_some()
        {
            return Err("duplicate or excessive nftset mapping".into());
        }
        Ok(())
    }

    pub fn resolve(&self, rules: &mut [Rule]) -> usize {
        let mut mapped = 0;
        for rule in rules {
            if let Some(target) = self.0.get(&(rule.ipv4, rule.set.clone())) {
                rule.set = Set::Ip(target.clone());
                mapped += 1;
            }
        }
        mapped
    }
}

struct Update {
    set: Set,
    address: IpAddr,
    ttl: u32,
}

fn executable(name: &str) -> Option<String> {
    ["/usr/sbin", "/sbin", "/usr/bin"]
        .iter()
        .map(|directory| format!("{directory}/{name}"))
        .find(|path| Path::new(path).is_file())
}

pub struct Writer {
    rules: Vec<Rule>,
    queue: mpsc::SyncSender<Update>,
    failures: Arc<AtomicU64>,
    dropped: AtomicU64,
    mapped: usize,
}

impl Writer {
    pub fn start(rules: Vec<Rule>, mapped: usize) -> io::Result<Option<Self>> {
        if rules.is_empty() {
            return Ok(None);
        }
        let ipset = executable("ipset");
        let nft = executable("nft");
        for rule in &rules {
            match &rule.set {
                Set::Ip(_) if ipset.is_none() => {
                    return Err(io::Error::other("ipset utility is missing"))
                }
                Set::Nft { .. } if nft.is_none() => return Err(io::Error::other(
                    "nft utility is missing; for fw3 use ipset or a configured nftset-ipset-map",
                )),
                _ => {}
            }
        }
        let failures = Arc::new(AtomicU64::new(0));
        let errors = Arc::clone(&failures);
        let (queue, receiver) = mpsc::sync_channel::<Update>(128);
        thread::Builder::new()
            .name("dns-firewall".into())
            .spawn(move || {
                let mut recent = HashMap::<(Set, IpAddr), Instant>::new();
                for update in receiver {
                    let key = (update.set.clone(), update.address);
                    let now = Instant::now();
                    if recent.get(&key).is_some_and(|until| *until > now) {
                        continue;
                    }
                    if recent.len() >= 512 {
                        recent.retain(|_, until| *until > now);
                        if recent.len() >= 512 {
                            recent.clear();
                        }
                    }
                    let success =
                        write_element(&update, ipset.as_deref(), nft.as_deref()).unwrap_or(false);
                    // Deduplicate cache-hit updates and prevent a failing set from
                    // starting a new process for each repeated DNS query.
                    let seconds = if success { update.ttl.min(20) } else { 5 };
                    recent.insert(key, now + Duration::from_secs(u64::from(seconds)));
                    if !success {
                        errors.fetch_add(1, Ordering::Relaxed);
                    }
                }
            })?;
        Ok(Some(Self {
            rules,
            queue,
            failures,
            dropped: AtomicU64::new(0),
            mapped,
        }))
    }

    pub fn observe(&self, query: &[u8], reply: &[u8]) {
        let Some(name) = wire::question_name(query) else {
            return;
        };
        let matching: Vec<_> = self
            .rules
            .iter()
            .filter(|rule| rule.domain.matches(name))
            .take(8)
            .collect();
        if matching.is_empty() {
            return;
        }
        let Some(addresses) = wire::address_answers(query, reply) else {
            return;
        };
        for rule in matching {
            for &(address, ttl) in &addresses {
                if address.is_ipv4() != rule.ipv4 || ttl == 0 {
                    continue;
                }
                if self
                    .queue
                    .try_send(Update {
                        set: rule.set.clone(),
                        address,
                        ttl: ttl.min(86_400),
                    })
                    .is_err()
                {
                    self.dropped.fetch_add(1, Ordering::Relaxed);
                }
            }
        }
    }

    pub fn status(&self) -> serde_json::Value {
        serde_json::json!({ "rules": self.rules.len(), "mapped_to_ipset": self.mapped, "errors": self.failures.load(Ordering::Relaxed),
            "dropped": self.dropped.load(Ordering::Relaxed) })
    }
}

fn write_element(update: &Update, ipset: Option<&str>, nft: Option<&str>) -> io::Result<bool> {
    let address = update.address.to_string();
    let ttl = update.ttl.to_string();
    let mut command = match &update.set {
        Set::Ip(set) => {
            let mut command = Command::new(ipset.unwrap());
            command.args(["-exist", "add", set, &address, "timeout", &ttl]);
            command
        }
        Set::Nft { family, table, set } => {
            let mut command = Command::new(nft.unwrap());
            let timeout = format!("{ttl}s");
            command.args([
                "add", "element", family, table, set, "{", &address, "timeout", &timeout, "}",
            ]);
            command
        }
    };
    let mut child = command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()?;
    let deadline = Instant::now() + Duration::from_millis(650);
    while Instant::now() < deadline {
        if let Some(status) = child.try_wait()? {
            return Ok(status.success());
        }
        thread::sleep(Duration::from_millis(10));
    }
    let _ = child.kill();
    let _ = child.wait();
    Ok(false)
}

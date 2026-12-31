mod audit;
mod firewall;
mod inbound;
mod ip_policy;
mod local_records;
mod mdns;
mod neighbors;
mod policy;
mod proxy;
mod quic;
mod request_windows;
mod tls;
mod udp;
mod wire;

use proxy::Proxy;
use rustls::ClientConfig;
use std::borrow::Cow;
use std::collections::{HashMap, HashSet, VecDeque};
use std::env;
use std::fmt::Write as FmtWrite;
use std::fs::{self, OpenOptions};
use std::io::{self, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::process;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const MAX_PACKET: usize = 65_535;
const MAX_CACHE_FILE: usize = 1_048_576;

#[derive(Clone)]
struct ListenerConfig {
    address: SocketAddr,
    group: Option<String>,
}

#[derive(Clone)]
struct Config {
    listen: SocketAddr,
    extra_listens: Vec<ListenerConfig>,
    upstreams: Vec<Upstream>,
    upstream_groups: Vec<String>,
    routes: policy::Routes,
    proxy: Option<Proxy>,
    workers: usize,
    cache_entries: usize,
    timeout: Duration,
    rules: Vec<Rule>,
    local_records: Option<Box<local_records::LocalRecords>>,
    retry_servfail: bool,
    ttl_min: u32,
    stale_seconds: u32,
    stale_refresh: bool,
    control_listen: Option<SocketAddr>,
    cache_file: Option<PathBuf>,
    cache_checkpoint_seconds: u64,
    tls_ca_der: Option<PathBuf>,
    query_log_entries: usize,
    analytics_entries: usize,
    time_buckets: bool,
    event_log_entries: usize,
    dns64: Option<wire::Dns64Prefix>,
    mdns: Option<(policy::Network, std::net::Ipv4Addr)>,
    firewall: Vec<firewall::Rule>,
    firewall_mappings: firewall::IpSetMappings,
    mapped_firewall_rules: usize,
    mac_interface: Option<String>,
    domain_sets: policy::DomainSets,
    remaining_domains: usize,
    ecs: [Option<policy::Network>; 2],
    ip_policy: ip_policy::Policy,
    audit_file: Option<PathBuf>,
    audit_names: bool,
    audit_file_limit_kib: u64,
    audit_archives: u8,
    inbound: inbound::Settings,
}

#[derive(Clone)]
enum Upstream {
    Udp(SocketAddr),
    Tcp(SocketAddr),
    Dot(SecureUpstream),
    Doh(SecureUpstream),
    Doq(SecureUpstream),
    Doh3(SecureUpstream),
}

#[derive(Clone)]
struct SecureUpstream {
    address: SocketAddr,
    host: String,
    path: String,
}

impl Upstream {
    fn address(&self) -> SocketAddr {
        match self {
            Self::Udp(address) | Self::Tcp(address) => *address,
            Self::Dot(route) | Self::Doh(route) | Self::Doq(route) | Self::Doh3(route) => {
                route.address
            }
        }
    }

    fn is_quic(&self) -> bool {
        matches!(self, Self::Doq(_) | Self::Doh3(_))
    }

    fn secure(value: &str, doh: bool) -> Result<SecureUpstream, String> {
        let (identity, address) = value
            .split_once('=')
            .ok_or("secure upstream must be host=IP:port or host/path=IP:port")?;
        let address: SocketAddr = address
            .parse()
            .map_err(|_| "secure upstream requires numeric IP:port")?;
        let (host, path) = if doh {
            let (host, path) = identity.split_once('/').ok_or("DoH requires host/path")?;
            (host, Some(format!("/{path}")))
        } else {
            (identity, None)
        };
        if host.is_empty()
            || host.len() > 253
            || host.split('.').any(|label| {
                label.is_empty()
                    || label.len() > 63
                    || label.starts_with('-')
                    || label.ends_with('-')
                    || !label
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            })
            || path.as_ref().is_some_and(|path| {
                path.len() > 512
                    || path
                        .bytes()
                        .any(|byte| byte <= 32 || byte >= 127 || byte == b'#')
            })
        {
            return Err("invalid TLS hostname or DoH path".into());
        }
        Ok(SecureUpstream {
            address,
            host: host.to_ascii_lowercase(),
            path: path.unwrap_or_default(),
        })
    }
}

#[derive(Clone)]
enum RuleAction {
    Address(IpAddr),
    Hosts {
        ipv4: Option<IpAddr>,
        ipv6: Option<IpAddr>,
    },
    Cname(Vec<u8>),
    Block,
}

#[derive(Clone)]
struct Rule {
    wire_domain: Vec<u8>,
    include_subdomains: bool,
    action: RuleAction,
}

impl Rule {
    fn new(domain: &str, action: RuleAction) -> Result<Self, String> {
        let include_subdomains = domain.starts_with('.');
        let wire_domain = wire::encode_domain(domain.trim_matches('.'))?;
        Ok(Self {
            wire_domain,
            include_subdomains,
            action,
        })
    }
}

struct RuleIndex {
    exact: HashMap<Vec<u8>, (usize, RuleAction)>,
    suffix: HashMap<Vec<u8>, (usize, RuleAction)>,
}

impl RuleIndex {
    fn new(rules: Vec<Rule>) -> Self {
        let mut index = Self {
            exact: HashMap::new(),
            suffix: HashMap::new(),
        };
        for (order, rule) in rules.into_iter().enumerate() {
            let table = if rule.include_subdomains {
                &mut index.suffix
            } else {
                &mut index.exact
            };
            table
                .entry(rule.wire_domain)
                .or_insert((order, rule.action));
        }
        index
    }

    fn find(&self, wire_name: &[u8]) -> Option<&RuleAction> {
        let name = wire_name.to_ascii_lowercase();
        let mut best = self
            .exact
            .get(&name)
            .map(|(order, action)| (*order, action));
        let mut at = 0;
        while let Some(&length) = name.get(at) {
            if let Some((order, action)) = self.suffix.get(&name[at..]) {
                if best.is_none_or(|(current, _)| order < &current) {
                    best = Some((*order, action));
                }
            }
            if length == 0 {
                break;
            }
            at += 1 + length as usize;
        }
        best.map(|(_, action)| action)
    }

    fn is_empty(&self) -> bool {
        self.exact.is_empty() && self.suffix.is_empty()
    }
}

fn add_hosts(contents: &str, rules: &mut Vec<Rule>) -> Result<(), String> {
    let mut added = 0usize;
    let mut names_in_file = HashMap::<Vec<u8>, usize>::new();
    for (index, line) in contents.lines().enumerate() {
        let line = line.split('#').next().unwrap_or("").trim();
        if line.is_empty() {
            continue;
        }
        let mut parts = line.split_whitespace();
        let address: IpAddr = parts
            .next()
            .ok_or_else(|| format!("hosts line {} has no IP", index + 1))?
            .parse()
            .map_err(|_| format!("hosts line {} has an invalid IP", index + 1))?;
        let mut names = 0;
        for name in parts {
            if added >= 4_096 {
                return Err("hosts file exceeds 4096 names".into());
            }
            let rule = Rule::new(name, RuleAction::Address(address))
                .map_err(|error| format!("hosts line {}: {error}", index + 1))?;
            if let Some(&at) = names_in_file.get(&rule.wire_domain) {
                if let RuleAction::Hosts { ipv4, ipv6 } = &mut rules[at].action {
                    match address {
                        IpAddr::V4(_) => {
                            ipv4.get_or_insert(address);
                        }
                        IpAddr::V6(_) => {
                            ipv6.get_or_insert(address);
                        }
                    }
                }
            } else {
                names_in_file.insert(rule.wire_domain.clone(), rules.len());
                rules.push(Rule {
                    action: RuleAction::Hosts {
                        ipv4: address.is_ipv4().then_some(address),
                        ipv6: address.is_ipv6().then_some(address),
                    },
                    ..rule
                });
            }
            added += 1;
            names += 1;
        }
        if names == 0 {
            return Err(format!("hosts line {} has no name", index + 1));
        }
    }
    Ok(())
}

impl Config {
    fn parse() -> Result<Self, String> {
        Self::parse_args(env::args().skip(1))
    }

    fn parse_args(args: impl IntoIterator<Item = String>) -> Result<Self, String> {
        let mut config = Self {
            listen: "127.0.0.1:5353".parse().unwrap(),
            extra_listens: Vec::new(),
            upstreams: Vec::new(),
            upstream_groups: Vec::new(),
            routes: policy::Routes::default(),
            proxy: None,
            workers: 4,
            cache_entries: 512,
            timeout: Duration::from_millis(1500),
            rules: Vec::new(),
            local_records: None,
            retry_servfail: false,
            ttl_min: 0,
            stale_seconds: 0,
            stale_refresh: false,
            control_listen: None,
            cache_file: None,
            cache_checkpoint_seconds: 300,
            tls_ca_der: None,
            query_log_entries: 0,
            analytics_entries: 0,
            time_buckets: false,
            event_log_entries: 64,
            dns64: None,
            mdns: None,
            firewall: Vec::new(),
            firewall_mappings: firewall::IpSetMappings::default(),
            mapped_firewall_rules: 0,
            mac_interface: None,
            domain_sets: policy::DomainSets::new(),
            remaining_domains: 32_768,
            ecs: [None; 2],
            ip_policy: ip_policy::Policy::default(),
            audit_file: None,
            audit_names: false,
            audit_file_limit_kib: audit::DEFAULT_LIMIT_KIB,
            audit_archives: audit::DEFAULT_ARCHIVES,
            inbound: inbound::Settings::default(),
        };
        let mut args = args.into_iter();
        while let Some(flag) = args.next() {
            let value = args
                .next()
                .ok_or_else(|| format!("missing value for {flag}"))?;
            if flag == "--config" {
                config.load_file(Path::new(&value))?;
            } else {
                config.apply(&flag, &value, Path::new("."))?;
            }
        }
        config.inbound.validate()?;
        config.routes.resolve_sets(&config.domain_sets)?;
        for rule in &mut config.firewall {
            rule.resolve_domains(&config.domain_sets)?;
        }
        config.domain_sets.clear();
        config.mapped_firewall_rules = config.firewall_mappings.resolve(&mut config.firewall);
        if config.routes.uses_mac() && config.mac_interface.is_none() {
            return Err("MAC rules require mac-interface".into());
        }
        if config.mac_interface.is_some() && neighbors::ip_command().is_none() {
            return Err("MAC rules require the ip utility".into());
        }
        if let (Some(audit), Some(cache)) = (&config.audit_file, &config.cache_file) {
            if audit == cache
                || (1..=crate::audit::MAX_ARCHIVES)
                    .any(|index| crate::audit::archive_path(audit, index) == *cache)
            {
                return Err("audit and resolver cache require separate files".into());
            }
        }
        if config.inbound.listeners().any(|address| {
            address == config.listen
                || config.has_extra_listener(address)
                || config.control_listen == Some(address)
                || config
                    .upstreams
                    .iter()
                    .any(|upstream| upstream.address() == address)
        }) {
            return Err("encrypted listener conflicts with another DNS endpoint".into());
        }
        if !config.upstream_groups.iter().any(|name| name == "default") {
            return Err("configure at least one default upstream".into());
        }
        for group in config
            .extra_listens
            .iter()
            .filter_map(|listener| listener.group.as_ref())
        {
            if !config.upstream_groups.contains(group) {
                return Err(format!(
                    "listener profile references an unknown upstream group: {group}"
                ));
            }
        }
        if config
            .extra_listens
            .iter()
            .enumerate()
            .any(|(index, listener)| {
                listener.address == config.listen
                    || config.extra_listens[..index]
                        .iter()
                        .any(|previous| previous.address == listener.address)
            })
        {
            return Err("duplicate DNS listener address".into());
        }
        for group in config.routes.referenced_groups() {
            if !config.upstream_groups.iter().any(|name| name == group) {
                return Err(format!(
                    "policy references an unknown upstream group: {group}"
                ));
            }
        }
        if config.upstreams.len() > 64
            || config.extra_listens.len() > 7
            || !(1..=32).contains(&config.workers)
            || config.cache_entries > 16_384
            || config.query_log_entries > 4_096
            || config.analytics_entries > 256
            || config.event_log_entries > 512
            || config.timeout.as_millis() < 50
            || config.timeout.as_millis() > 30_000
            || config.upstreams.iter().any(|upstream| {
                upstream.address() == config.listen || config.has_extra_listener(upstream.address())
            })
            || config.proxy.is_some_and(|proxy| {
                proxy.address() == config.listen
                    || config.has_extra_listener(proxy.address())
                    || config.control_listen == Some(proxy.address())
                    || config
                        .upstreams
                        .iter()
                        .any(|upstream| upstream.address() == proxy.address())
                    || config
                        .upstreams
                        .iter()
                        .any(|upstream| matches!(upstream, Upstream::Udp(_)) || upstream.is_quic())
            })
            || config.ttl_min > 3_600
            || config.stale_seconds > 3_600
            || (config.stale_refresh && config.stale_seconds == 0)
            || config.control_listen.is_some_and(|control| {
                !control.ip().is_loopback()
                    || control == config.listen
                    || config.has_extra_listener(control)
            })
            || !(1..=3_600).contains(&config.cache_checkpoint_seconds)
        {
            return Err(
                "specify a DNS upstream; proxy requires TCP/DoT/DoH only; workers 1..32, cache 0..16384, timeout 50..30000ms"
                    .into(),
            );
        }
        Ok(config)
    }

    fn has_extra_listener(&self, address: SocketAddr) -> bool {
        self.extra_listens
            .iter()
            .any(|listener| listener.address == address)
    }

    fn load_file(&mut self, path: &Path) -> Result<(), String> {
        let contents = fs::read_to_string(path)
            .map_err(|error| format!("cannot read config {}: {error}", path.display()))?;
        if contents.len() > 65_536 {
            return Err("config file exceeds 64 KiB".into());
        }
        for (index, line) in contents.lines().enumerate() {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let (flag, value) = line
                .split_once(char::is_whitespace)
                .ok_or_else(|| format!("config line {} needs a value", index + 1))?;
            let value = value.trim();
            if value.is_empty() || (flag != "txt-record" && value.contains(char::is_whitespace)) {
                return Err(format!("invalid config value at line {}", index + 1));
            }
            if flag == "config" || flag.starts_with("--") {
                return Err(format!("invalid config directive at line {}", index + 1));
            }
            self.apply(
                &format!("--{flag}"),
                value,
                path.parent().unwrap_or(Path::new(".")),
            )
            .map_err(|error| format!("config line {}: {error}", index + 1))?;
        }
        Ok(())
    }

    fn apply(&mut self, flag: &str, value: &str, base: &Path) -> Result<(), String> {
        match flag {
            "--listen" => self.listen = value.parse().map_err(|_| "invalid listen address")?,
            "--listen-extra" => self.extra_listens.push(ListenerConfig {
                address: value.parse().map_err(|_| "invalid extra listen address")?,
                group: None,
            }),
            "--listen-profile" => {
                let (address, group) = value
                    .split_once(',')
                    .ok_or("listener profile requires IP:port,group")?;
                self.extra_listens.push(ListenerConfig {
                    address: address
                        .parse::<SocketAddr>()
                        .ok()
                        .filter(|address| address.port() != 0)
                        .ok_or("invalid listener profile address")?,
                    group: Some(policy::group_name(group)?),
                });
            }
            "--upstream" => self.upstreams.push(Upstream::Udp(
                value.parse().map_err(|_| "invalid upstream address")?,
            )),
            "--tcp-upstream" => self.upstreams.push(Upstream::Tcp(
                value.parse().map_err(|_| "invalid TCP upstream address")?,
            )),
            "--group-upstream" => {
                let mut parts = value.splitn(3, ',');
                let group = policy::group_name(parts.next().unwrap_or_default())?;
                let flag = match parts.next() {
                    Some("udp") => "--upstream",
                    Some("tcp") => "--tcp-upstream",
                    Some("dot") => "--dot",
                    Some("doh") => "--doh",
                    Some("doq") => "--doq",
                    Some("doh3") => "--doh3",
                    _ => return Err("group-upstream requires group,protocol,endpoint".into()),
                };
                self.apply(flag, parts.next().ok_or("missing group endpoint")?, base)?;
                *self.upstream_groups.last_mut().unwrap() = group;
            }
            "--domain-group"
            | "--client-group"
            | "--client-block"
            | "--domain-set-block"
            | "--domain-set-address" => self.routes.add(&flag[2..], value)?,
            "--mac-interface" => self.mac_interface = Some(neighbors::interface_name(value)?),
            "--domain-set" | "--domain-set-entry" => {
                let (name, value) = value
                    .split_once(',')
                    .ok_or("domain list requires name,path or name,domain")?;
                let name = policy::group_name(name)?;
                if self.domain_sets.len() >= 32 && !self.domain_sets.contains_key(&name) {
                    return Err("too many domain lists (maximum 32)".into());
                }
                let list = Arc::make_mut(self.domain_sets.entry(name).or_default());
                if flag == "--domain-set" {
                    list.merge(policy::DomainList::load(
                        &base.join(value),
                        &mut self.remaining_domains,
                    )?);
                } else {
                    list.add(value, &mut self.remaining_domains)?;
                }
            }
            "--ecs-prefix" => {
                let network: policy::Network = value.parse()?;
                let (address, bits) = network.prefix();
                let family = usize::from(address.is_ipv6());
                if self.ecs[family].is_some()
                    || !value.contains('/')
                    || bits > if family == 0 { 24 } else { 56 }
                {
                    return Err(
                        "configure one aligned ECS CIDR per family, at most /24 or /56".into(),
                    );
                }
                self.ecs[family] = Some(network);
            }
            "--ip-allow" | "--ip-require" | "--ip-deny" | "--ip-ignore" | "--ip-nxdomain"
            | "--ip-alias" => {
                self.ip_policy.add(&flag[2..], value)?;
            }
            "--ip-rule-file" => {
                let (kind, path) = value
                    .split_once(',')
                    .ok_or("ip-rule-file requires action,path")?;
                if !matches!(
                    kind,
                    "allow" | "require" | "deny" | "ignore" | "nxdomain" | "alias"
                ) {
                    return Err("invalid IP rule file action".into());
                }
                let contents = policy::read_list(&base.join(path))?;
                let kind = format!("ip-{kind}");
                for (line, entry) in policy::entries(&contents) {
                    self.ip_policy
                        .add(&kind, entry)
                        .map_err(|error| format!("invalid IP list line {line}: {error}"))?;
                }
            }
            "--nftset-ipset-map" => self.firewall_mappings.add(value)?,
            "--ipset" | "--nftset" => {
                if self.firewall.len() >= 128 {
                    return Err("too many firewall rules".into());
                }
                self.firewall
                    .push(firewall::Rule::parse(&flag[2..], value)?);
            }
            "--audit-file" => {
                let path = base.join(value);
                if !path.is_absolute()
                    || path == self.cache_file.as_deref().unwrap_or(Path::new(""))
                {
                    return Err("audit-file requires a separate absolute path".into());
                }
                self.audit_file = Some(path);
            }
            "--audit-names" => {
                self.audit_names = match value {
                    "yes" => true,
                    "no" => false,
                    _ => return Err("audit-names must be yes or no".into()),
                }
            }
            "--audit-file-limit-kib" => {
                self.audit_file_limit_kib = value
                    .parse()
                    .ok()
                    .filter(|size| (16..=1024).contains(size))
                    .ok_or("audit-file-limit-kib must be 16..1024")?;
            }
            "--audit-archives" => {
                self.audit_archives = value
                    .parse()
                    .ok()
                    .filter(|count| *count <= audit::MAX_ARCHIVES)
                    .ok_or("audit-archives must be 0..4")?;
            }
            "--mdns-interface" => {
                let (interface, subnet) = value
                    .split_once(',')
                    .ok_or("mDNS requires IPv4,LAN-subnet")?;
                let interface: std::net::Ipv4Addr =
                    interface.parse().map_err(|_| "invalid mDNS IPv4")?;
                let subnet: policy::Network = subnet.parse()?;
                if !subnet.contains(interface.into())
                    || interface.is_unspecified()
                    || interface.is_multicast()
                {
                    return Err(
                        "mDNS interface must be a unicast IPv4 address inside its LAN subnet"
                            .into(),
                    );
                }
                self.mdns = Some((subnet, interface));
            }
            "--dot-listen" | "--doh-listen" | "--doq-listen" | "--doh3-listen" => {
                let address = Some(
                    value
                        .parse()
                        .map_err(|_| "invalid encrypted listener address")?,
                );
                match flag {
                    "--dot-listen" => self.inbound.dot = address,
                    "--doh-listen" => self.inbound.doh = address,
                    "--doq-listen" => self.inbound.doq = address,
                    _ => self.inbound.doh3 = address,
                }
            }
            "--encrypted-allow" => {
                if self.inbound.networks.len() >= 32 {
                    return Err("too many encrypted listener networks".into());
                }
                self.inbound.networks.push(value.parse()?);
            }
            "--encrypted-cert" => self.inbound.cert = Some(base.join(value)),
            "--encrypted-key" => self.inbound.key = Some(base.join(value)),
            "--proxy-socks5" => {
                if self.proxy.is_some() {
                    return Err("configure only one TCP proxy".into());
                }
                self.proxy = Some(Proxy::Socks5(
                    value.parse().map_err(|_| "invalid SOCKS5 proxy address")?,
                ));
            }
            "--proxy-http" => {
                if self.proxy.is_some() {
                    return Err("configure only one TCP proxy".into());
                }
                self.proxy = Some(Proxy::Http(
                    value.parse().map_err(|_| "invalid HTTP proxy address")?,
                ));
            }
            "--dot" => self
                .upstreams
                .push(Upstream::Dot(Upstream::secure(value, false)?)),
            "--doh" => self
                .upstreams
                .push(Upstream::Doh(Upstream::secure(value, true)?)),
            "--doq" => self
                .upstreams
                .push(Upstream::Doq(Upstream::secure(value, false)?)),
            "--doh3" => {
                let route = Upstream::secure(value, true)?;
                quic::uri(route.address, &route.host, &route.path)
                    .map_err(|_| "invalid DoH3 URI")?;
                self.upstreams.push(Upstream::Doh3(route));
            }
            "--dns64" => {
                if self.dns64.is_some() {
                    return Err("configure only one DNS64 prefix".into());
                }
                self.dns64 = Some(value.parse()?);
            }
            "--tls-ca-der" => self.tls_ca_der = Some(base.join(value)),
            "--workers" => self.workers = value.parse().map_err(|_| "invalid worker count")?,
            "--cache-entries" => {
                self.cache_entries = value.parse().map_err(|_| "invalid cache size")?
            }
            "--query-log-entries" => {
                self.query_log_entries = value.parse().map_err(|_| "invalid query log size")?
            }
            "--analytics-entries" => {
                self.analytics_entries = value.parse().map_err(|_| "invalid analytics size")?
            }
            "--event-log-entries" => {
                self.event_log_entries = value.parse().map_err(|_| "invalid event log size")?
            }
            "--time-buckets" => {
                self.time_buckets = match value {
                    "yes" => true,
                    "no" => false,
                    _ => return Err("time-buckets must be yes or no".into()),
                }
            }
            "--timeout-ms" => {
                self.timeout = Duration::from_millis(value.parse().map_err(|_| "invalid timeout")?)
            }
            "--address" => {
                let (domain, ip) = value
                    .split_once('=')
                    .ok_or("address rule must be domain=IP")?;
                let address = ip.parse().map_err(|_| "invalid address rule IP")?;
                self.rules
                    .push(Rule::new(domain, RuleAction::Address(address))?);
            }
            "--cname" => {
                let (domain, target) = value
                    .split_once('=')
                    .ok_or("CNAME rule must be domain=target")?;
                if domain.starts_with('.') || target.starts_with('.') {
                    return Err("CNAME requires exact source and target names".into());
                }
                let destination = Rule::new(target, RuleAction::Block)?.wire_domain;
                let source = Rule::new(domain, RuleAction::Block)?;
                if source.wire_domain == destination {
                    return Err("CNAME cannot point to itself".into());
                }
                self.rules.push(Rule {
                    action: RuleAction::Cname(destination),
                    ..source
                });
            }
            "--block" => self.rules.push(Rule::new(value, RuleAction::Block)?),
            "--txt-record" => self
                .local_records
                .get_or_insert_with(Box::default)
                .add_txt(value)?,
            "--srv-record" => self
                .local_records
                .get_or_insert_with(Box::default)
                .add_srv(value)?,
            "--svcb-record" | "--https-record" => self
                .local_records
                .get_or_insert_with(Box::default)
                .add_service_binding(value, flag == "--https-record")?,
            "--block-file" => {
                let path = base.join(value);
                let contents = fs::read_to_string(&path).map_err(|error| {
                    format!("cannot read block file {}: {error}", path.display())
                })?;
                if contents.len() > 1_048_576 {
                    return Err("block file exceeds 1 MiB".into());
                }
                for (index, line) in contents.lines().enumerate() {
                    let domain = line.trim();
                    if domain.is_empty() || domain.starts_with('#') {
                        continue;
                    }
                    self.rules.push(
                        Rule::new(domain, RuleAction::Block)
                            .map_err(|error| format!("block file line {}: {error}", index + 1))?,
                    );
                }
            }
            "--hosts-file" => {
                let path = base.join(value);
                let metadata = fs::metadata(&path).map_err(|error| {
                    format!("cannot inspect hosts file {}: {error}", path.display())
                })?;
                if metadata.len() > 262_144 {
                    return Err("hosts file exceeds 256 KiB".into());
                }
                let contents = fs::read_to_string(&path).map_err(|error| {
                    format!("cannot read hosts file {}: {error}", path.display())
                })?;
                add_hosts(&contents, &mut self.rules)?;
            }
            "--retry-servfail" => {
                self.retry_servfail = match value {
                    "yes" => true,
                    "no" => false,
                    _ => return Err("retry-servfail must be yes or no".into()),
                }
            }
            "--ttl-min" => self.ttl_min = value.parse().map_err(|_| "invalid TTL floor")?,
            "--serve-stale-seconds" => {
                self.stale_seconds = value.parse().map_err(|_| "invalid stale window")?
            }
            "--stale-refresh" => {
                self.stale_refresh = match value {
                    "yes" => true,
                    "no" => false,
                    _ => return Err("stale-refresh must be yes or no".into()),
                }
            }
            "--control-listen" => {
                self.control_listen = Some(value.parse().map_err(|_| "invalid control address")?)
            }
            "--cache-file" => self.cache_file = Some(base.join(value)),
            "--cache-checkpoint-seconds" => {
                self.cache_checkpoint_seconds =
                    value.parse().map_err(|_| "invalid checkpoint interval")?
            }
            _ => return Err(format!("unknown option {flag}")),
        }
        if self.upstream_groups.len() < self.upstreams.len() {
            self.upstream_groups.push("default".into());
        }
        Ok(())
    }
}

struct Entry {
    response: Vec<u8>,
    ttl_offsets: wire::TtlOffsets,
    inserted: Instant,
    lifetime: u32,
    name_error: bool,
    negative: bool,
}

struct Cache {
    items: HashMap<Arc<[u8]>, Entry>,
    order: VecDeque<Arc<[u8]>>,
    capacity: usize,
    ttl_min: u32,
    stale_seconds: u32,
}

impl Cache {
    fn new(capacity: usize, ttl_min: u32, stale_seconds: u32) -> Self {
        Self {
            items: HashMap::new(),
            order: VecDeque::new(),
            capacity,
            ttl_min,
            stale_seconds,
        }
    }

    fn clear(&mut self) -> usize {
        let count = self.items.len();
        self.items.clear();
        self.order.clear();
        count
    }

    fn get(&mut self, query: &[u8]) -> Option<Vec<u8>> {
        let positive_key = wire::cache_key(query)?;
        if let Some(reply) = self.lookup_key(positive_key, query, false) {
            return Some(reply);
        }
        let mut key = [0; wire::MAX_NAME_KEY];
        self.lookup_key(
            wire::negative_name_key(query, positive_key, &mut key)?,
            query,
            false,
        )
    }

    fn get_stale(&mut self, query: &[u8]) -> Option<Vec<u8>> {
        let key = wire::cache_key(query)?;
        self.lookup_key(key, query, true)
    }

    fn lookup_key(&mut self, key: &[u8], query: &[u8], stale: bool) -> Option<Vec<u8>> {
        let entry = self.items.get(key)?;
        let age = entry.inserted.elapsed().as_secs();
        let lifetime = u64::from(entry.lifetime);
        let stale_window = if entry.negative {
            0
        } else {
            u64::from(self.stale_seconds)
        };
        if age >= lifetime + stale_window {
            self.items.remove(key);
            self.order.retain(|entry_key| entry_key.as_ref() != key);
            return None;
        }
        if stale != (age >= lifetime) {
            return None;
        }
        let mut reply = entry.response.clone();
        reply[..2].copy_from_slice(&query[..2]);
        if entry.name_error {
            wire::replace_question_type(&mut reply, query);
        }
        let elapsed = age.min(u64::from(u32::MAX)) as u32;
        for offset in entry.ttl_offsets.iter() {
            let initial = u32::from_be_bytes(reply[offset..offset + 4].try_into().unwrap());
            let remaining = if stale {
                3
            } else {
                initial.saturating_sub(elapsed)
            };
            reply[offset..offset + 4].copy_from_slice(&remaining.to_be_bytes());
        }
        Some(wire::ensure_opt(query, reply))
    }

    fn put(&mut self, query: &[u8], reply: &[u8]) {
        self.put_matched_with_floor(query, reply, self.ttl_min);
    }

    fn put_matched_with_floor(&mut self, query: &[u8], reply: &[u8], floor: u32) {
        if self.capacity == 0 || reply.len() > 4096 {
            return;
        }
        let Some(plan) = wire::cache_plan(query, reply) else {
            return;
        };
        let Some(positive_key) = wire::cache_key(query) else {
            return;
        };
        let mut key_buffer = [0; wire::MAX_NAME_KEY];
        let key = if plan.name_error {
            let Some(key) = wire::negative_name_key(query, positive_key, &mut key_buffer) else {
                return;
            };
            key
        } else {
            positive_key
        };
        let mut stored = Vec::new();
        let key = if let Some((previous, _)) = self.items.get_key_value(key) {
            Arc::clone(previous)
        } else {
            while self.items.len() >= self.capacity {
                if let Some(old) = self.order.pop_front() {
                    if let Some(entry) = self.items.remove(&old) {
                        if (plan.end..=2 * plan.end).contains(&entry.response.capacity()) {
                            stored = entry.response;
                            stored.clear();
                        }
                    }
                } else {
                    break;
                }
            }
            let key = Arc::<[u8]>::from(key);
            self.order.push_back(Arc::clone(&key));
            key
        };
        stored.extend_from_slice(&reply[..plan.end]);
        stored[10..12].copy_from_slice(&0u16.to_be_bytes());
        if plan.negative {
            for offset in plan.ttl_offsets.iter() {
                let initial = u32::from_be_bytes(stored[offset..offset + 4].try_into().unwrap());
                stored[offset..offset + 4].copy_from_slice(&initial.min(plan.ttl).to_be_bytes());
            }
        }
        let lifetime = if plan.negative {
            plan.ttl
        } else {
            plan.ttl.max(floor)
        };
        if lifetime == 0 {
            return;
        }
        if !plan.negative {
            for offset in plan.ttl_offsets.iter() {
                let initial = u32::from_be_bytes(stored[offset..offset + 4].try_into().unwrap());
                stored[offset..offset + 4].copy_from_slice(&initial.max(floor).to_be_bytes());
            }
        }
        self.items.insert(
            key,
            Entry {
                response: stored,
                ttl_offsets: plan.ttl_offsets,
                inserted: Instant::now(),
                lifetime,
                name_error: plan.name_error,
                negative: plan.negative,
            },
        );
    }

    fn snapshot(&self) -> Vec<u8> {
        let mut data = b"DWRTDNS1".to_vec();
        let saved_at = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        data.extend_from_slice(&saved_at.to_be_bytes());
        data.extend_from_slice(&0u16.to_be_bytes());
        let mut count = 0u16;
        for key in self.order.iter().rev() {
            let Some(entry) = self.items.get(key) else {
                continue;
            };
            let elapsed = entry.inserted.elapsed().as_secs();
            if elapsed >= u64::from(entry.lifetime)
                || key.len() > 4096
                || entry.response.len() > 4096
            {
                continue;
            }
            if data.len() + 4 + key.len() + entry.response.len() > MAX_CACHE_FILE {
                continue;
            }
            let mut reply = entry.response.clone();
            let elapsed = elapsed as u32;
            for offset in entry.ttl_offsets.iter() {
                let initial = u32::from_be_bytes(reply[offset..offset + 4].try_into().unwrap());
                reply[offset..offset + 4]
                    .copy_from_slice(&initial.saturating_sub(elapsed).to_be_bytes());
            }
            data.extend_from_slice(&(key.len() as u16).to_be_bytes());
            data.extend_from_slice(&(reply.len() as u16).to_be_bytes());
            data.extend_from_slice(key);
            data.extend_from_slice(&reply);
            count += 1;
        }
        data[16..18].copy_from_slice(&count.to_be_bytes());
        data
    }

    fn restore(&mut self, data: &[u8]) -> Result<usize, &'static str> {
        if data.len() < 18 || data.len() > MAX_CACHE_FILE || &data[..8] != b"DWRTDNS1" {
            return Err("invalid cache header");
        }
        let saved_at = u64::from_be_bytes(data[8..16].try_into().unwrap());
        let current_time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        if saved_at > current_time.saturating_add(60) {
            return Err("cache checkpoint has a future timestamp");
        }
        let offline = current_time.saturating_sub(saved_at).min(u32::MAX as u64) as u32;
        let count = u16::from_be_bytes(data[16..18].try_into().unwrap()) as usize;
        let mut at = 18;
        let mut loaded = 0;
        for _ in 0..count {
            let lengths = data.get(at..at + 4).ok_or("truncated cache lengths")?;
            let key_len = u16::from_be_bytes(lengths[..2].try_into().unwrap()) as usize;
            let reply_len = u16::from_be_bytes(lengths[2..].try_into().unwrap()) as usize;
            at += 4;
            if key_len > 4096 || reply_len > 4096 {
                return Err("oversized cache entry");
            }
            let key = data.get(at..at + key_len).ok_or("truncated cache key")?;
            at += key_len;
            let mut reply = data
                .get(at..at + reply_len)
                .ok_or("truncated cache response")?
                .to_vec();
            at += reply_len;
            let (negative_name, query_key) = if key.first() == Some(&0xff) {
                (true, &key[1..])
            } else {
                (false, key)
            };
            if reply.len() < 12 {
                continue;
            }
            let mut query = Vec::with_capacity(query_key.len() + 2);
            query.extend_from_slice(&reply[..2]);
            query.extend_from_slice(query_key);
            if negative_name {
                wire::replace_question_type(&mut query, &reply);
            }
            let Some(positive_key) = wire::cache_key(&query) else {
                continue;
            };
            let mut key_buffer = [0; wire::MAX_NAME_KEY];
            let expected = if negative_name {
                wire::negative_name_key(&query, positive_key, &mut key_buffer)
            } else {
                Some(positive_key)
            };
            if expected != Some(key) {
                continue;
            }
            let Some(plan) = wire::cacheable_reply(&query, &reply) else {
                continue;
            };
            for offset in plan.ttl_offsets.iter() {
                let initial = u32::from_be_bytes(reply[offset..offset + 4].try_into().unwrap());
                reply[offset..offset + 4]
                    .copy_from_slice(&initial.saturating_sub(offline).to_be_bytes());
            }
            let before = self.items.len();
            self.put_matched_with_floor(&query, &reply, 0);
            if self.items.len() > before {
                loaded += 1;
            }
        }
        if at != data.len() {
            return Err("trailing cache data");
        }
        Ok(loaded)
    }
}

fn write_cache_snapshot(path: &Path, data: &[u8]) -> io::Result<()> {
    let temp = path.with_extension(format!("tmp-{}", process::id()));
    let mut file = OpenOptions::new()
        .create_new(true)
        .write(true)
        .mode(0o600)
        .open(&temp)?;
    let result = file.write_all(data).and_then(|_| file.sync_data());
    drop(file);
    if result.is_err() {
        let _ = fs::remove_file(&temp);
        return result;
    }
    fs::rename(temp, path)
}

struct State {
    config: Config,
    rules: RuleIndex,
    cache: Mutex<Cache>,
    checkpoint_write: Mutex<()>,
    upstream_groups: HashMap<String, UpstreamGroup>,
    audit: Option<audit::Audit>,
    neighbors: Option<neighbors::Neighbors>,
    firewall: Option<firewall::Writer>,
    upstream_health: Vec<Mutex<UpstreamHealth>>,
    tls_config: Option<Arc<ClientConfig>>,
    tls_pools: Vec<tls::Pool>,
    quic: Option<quic::Quic>,
    quic_pools: Vec<quic::Pool>,
    queries: AtomicU64,
    request_windows: Option<Mutex<request_windows::RequestWindows>>,
    completed: AtomicU64,
    hits: AtomicU64,
    blocked: AtomicU64,
    failures: AtomicU64,
    total_duration_us: AtomicU64,
    started: Instant,
    history: Mutex<VecDeque<QueryEvent>>,
    events: Mutex<VecDeque<RunEvent>>,
    analytics: Mutex<Analytics>,
    buckets: Mutex<TimeBuckets>,
    refreshing: Mutex<HashSet<Vec<u8>>>,
    udp_pending: AtomicUsize,
    udp_handoff: Mutex<Option<udp::Channel>>,
}

#[derive(Default)]
struct UpstreamGroup {
    indices: Vec<usize>,
    next: AtomicUsize,
}

enum Candidates {
    One([usize; 1]),
    Many(Vec<usize>),
}

impl Candidates {
    fn as_slice(&self) -> &[usize] {
        match self {
            Self::One(index) => index,
            Self::Many(indices) => indices,
        }
    }
}

struct ForwardPlan {
    candidates: Candidates,
    cacheable_route: bool,
    pending: Option<udp::Pending>,
}

struct QueryEvent {
    timestamp: u64,
    client: IpAddr,
    domain: String,
    qtype: u16,
    rcode: u8,
    duration_us: u64,
}

struct RunEvent {
    timestamp: u64,
    upstream: usize,
    kind: &'static str,
    reason: &'static str,
}

#[derive(Default)]
struct Analytics {
    domains: HashMap<String, Estimate>,
    clients: HashMap<IpAddr, Estimate>,
}

#[derive(Clone, Copy)]
struct Estimate {
    count: u64,
    error: u64,
}

#[derive(Clone, Copy, Default)]
struct Bucket {
    period: u64,
    count: u64,
}

#[derive(Default)]
struct TimeBuckets {
    hours: [Bucket; 24],
    days: [Bucket; 31],
}

fn bump_estimate<K: Eq + std::hash::Hash + Clone>(
    map: &mut HashMap<K, Estimate>,
    key: K,
    capacity: usize,
) {
    if let Some(value) = map.get_mut(&key) {
        value.count = value.count.saturating_add(1);
    } else if map.len() < capacity {
        map.insert(key, Estimate { count: 1, error: 0 });
    } else if let Some((old, minimum)) = map
        .iter()
        .min_by_key(|(_, value)| value.count)
        .map(|(key, value)| (key.clone(), value.count))
    {
        map.remove(&old);
        map.insert(
            key,
            Estimate {
                count: minimum.saturating_add(1),
                error: minimum,
            },
        );
    }
}

struct UpstreamHealth {
    failures: u8,
    retry_after: Instant,
    attempts: u64,
    successes: u64,
    total_failures: u64,
    last_error: &'static str,
}

impl UpstreamHealth {
    fn new() -> Self {
        Self {
            failures: 0,
            retry_after: Instant::now(),
            attempts: 0,
            successes: 0,
            total_failures: 0,
            last_error: "none",
        }
    }

    fn failed(&mut self, reason: &'static str) {
        self.attempted();
        self.failures = self.failures.saturating_add(1);
        self.total_failures = self.total_failures.saturating_add(1);
        self.last_error = reason;
        let delay = 1u64 << self.failures.saturating_sub(1).min(5);
        self.retry_after = Instant::now() + Duration::from_secs(delay);
    }

    fn succeeded(&mut self) -> bool {
        self.attempted();
        let recovered = self.failures != 0;
        if recovered {
            self.retry_after = Instant::now();
        }
        self.failures = 0;
        self.successes = self.successes.saturating_add(1);
        self.last_error = "none";
        recovered
    }

    fn attempted(&mut self) {
        self.attempts = self.attempts.saturating_add(1);
    }
}

fn upstream_error_kind(error: &io::Error) -> &'static str {
    match error.kind() {
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock => "timeout",
        io::ErrorKind::ConnectionReset
        | io::ErrorKind::ConnectionAborted
        | io::ErrorKind::BrokenPipe
        | io::ErrorKind::UnexpectedEof => "connection_closed",
        io::ErrorKind::ConnectionRefused => "refused",
        io::ErrorKind::InvalidData => "protocol",
        io::ErrorKind::PermissionDenied => "permission",
        _ => "io",
    }
}

fn query_identity(query: &[u8]) -> Option<(String, u16)> {
    let name = wire::question_name(query)?;
    let qtype_bytes = query.get(12 + name.len()..14 + name.len())?;
    let mut domain = String::new();
    let mut at = 0;
    while let Some(&size) = name.get(at) {
        at += 1;
        if size == 0 {
            break;
        }
        if !domain.is_empty() {
            domain.push('.');
        }
        let label = name.get(at..at + size as usize)?;
        for &byte in label {
            if byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_' {
                domain.push((byte as char).to_ascii_lowercase());
            } else {
                let _ = write!(domain, "%{byte:02X}");
            }
        }
        at += size as usize;
    }
    Some((domain, u16::from_be_bytes([qtype_bytes[0], qtype_bytes[1]])))
}

impl State {
    fn record_query(
        &self,
        query: &[u8],
        reply: &[u8],
        client: SocketAddr,
        started: Instant,
        profile: Option<usize>,
    ) {
        if let Some(writer) = &self.firewall {
            writer.observe(query, reply);
        }
        if let Some(audit) = &self.audit {
            let domain = if self.config.audit_names {
                query_identity(query).map(|(name, _)| name)
            } else {
                None
            };
            audit.record(serde_json::json!({
                "timestamp": SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs(),
                "client": client.ip().to_string(),
                "group": self.query_group(query, client.ip(), self.client_mac(client.ip()), profile),
                "domain": domain,
                "qtype": wire::question_type(query),
                "rcode": reply.get(3).copied().unwrap_or(2) & 15,
                "duration_us": started.elapsed().as_micros().min(u64::MAX as u128) as u64,
            }));
        }
        let duration_us = started.elapsed().as_micros().min(u64::MAX as u128) as u64;
        self.completed.fetch_add(1, Ordering::Relaxed);
        self.total_duration_us
            .fetch_add(duration_us, Ordering::Relaxed);
        let timestamp = if self.config.time_buckets || self.config.query_log_entries > 0 {
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs()
        } else {
            0
        };
        if self.config.time_buckets {
            let mut buckets = self.buckets.lock().unwrap();
            let hour = timestamp / 3_600;
            let day = timestamp / 86_400;
            let hour_slot = &mut buckets.hours[hour as usize % 24];
            if hour_slot.period != hour {
                *hour_slot = Bucket {
                    period: hour,
                    count: 0,
                };
            }
            hour_slot.count = hour_slot.count.saturating_add(1);
            let day_slot = &mut buckets.days[day as usize % 31];
            if day_slot.period != day {
                *day_slot = Bucket {
                    period: day,
                    count: 0,
                };
            }
            day_slot.count = day_slot.count.saturating_add(1);
        }
        if self.config.query_log_entries == 0 && self.config.analytics_entries == 0 {
            return;
        }
        let Some((domain, qtype)) = query_identity(query) else {
            return;
        };
        if self.config.analytics_entries > 0 {
            let mut analytics = self.analytics.lock().unwrap();
            bump_estimate(
                &mut analytics.domains,
                domain.clone(),
                self.config.analytics_entries,
            );
            bump_estimate(
                &mut analytics.clients,
                client.ip(),
                self.config.analytics_entries,
            );
        }
        if self.config.query_log_entries == 0 {
            return;
        }
        let event = QueryEvent {
            timestamp,
            client: client.ip(),
            domain,
            qtype,
            rcode: reply.get(3).copied().unwrap_or(2) & 15,
            duration_us,
        };
        let mut history = self.history.lock().unwrap();
        if history.len() >= self.config.query_log_entries {
            history.pop_front();
        }
        history.push_back(event);
    }

    fn resolve(
        self: &Arc<Self>,
        query: &[u8],
        tcp: bool,
        peer: IpAddr,
        profile: Option<usize>,
    ) -> Vec<u8> {
        self.queries.fetch_add(1, Ordering::Relaxed);
        let mac = self.client_mac(peer);
        if let Some(reply) = self.resolve_fast(query, tcp, peer, mac, profile) {
            return reply;
        }
        self.resolve_planned(query, tcp, peer, mac, profile, None)
    }

    fn client_mac(&self, peer: IpAddr) -> Option<neighbors::Mac> {
        self.neighbors.as_ref().and_then(|table| table.get(peer))
    }

    fn resolve_fast(
        self: &Arc<Self>,
        query: &[u8],
        tcp: bool,
        peer: IpAddr,
        mac: Option<neighbors::Mac>,
        profile: Option<usize>,
    ) -> Option<Vec<u8>> {
        if !wire::valid_query(query) || !wire::sanitize_query_options(query) {
            return Some(wire::ensure_opt(query, wire::error_reply(query, 1)));
        }
        if self.config.routes.blocked(query, peer, mac) {
            self.blocked.fetch_add(1, Ordering::Relaxed);
            return Some(wire::ensure_opt(query, wire::error_reply(query, 3)));
        }
        if !self.rules.is_empty() || self.config.local_records.is_some() {
            if let Some(name) = wire::question_name(query) {
                let rule = if self.rules.is_empty() {
                    None
                } else {
                    self.rules.find(name)
                };
                if !matches!(rule, Some(RuleAction::Block | RuleAction::Cname(_))) {
                    if let Some(reply) = self
                        .config
                        .local_records
                        .as_ref()
                        .and_then(|records| records.reply(query, name))
                    {
                        let reply = wire::ensure_opt(query, reply);
                        return Some(if !tcp && reply.len() > wire::udp_limit(query) {
                            wire::truncated_reply(query)
                        } else {
                            reply
                        });
                    }
                }
                if let Some(rule) = rule {
                    return Some(match rule {
                        RuleAction::Block => {
                            self.blocked.fetch_add(1, Ordering::Relaxed);
                            wire::ensure_opt(query, wire::error_reply(query, 3))
                        }
                        RuleAction::Address(address) => self.local_address_reply(query, *address),
                        RuleAction::Hosts { ipv4, ipv6 } => {
                            let address = if wire::question_type(query) == Some(28) {
                                (*ipv6).or(*ipv4)
                            } else {
                                (*ipv4).or(*ipv6)
                            };
                            self.local_address_reply(query, address.unwrap())
                        }
                        RuleAction::Cname(target) => {
                            wire::ensure_opt(query, wire::cname_reply(query, target))
                        }
                    });
                }
            }
        }
        if let Some(address) = self.config.routes.address(query) {
            return Some(self.local_address_reply(query, address));
        }
        // The persisted cache belongs to the default group. Never share
        // split-horizon answers across client or domain routes.
        if profile.is_some()
            || self.config.ecs.iter().any(Option::is_some)
            || self.config.routes.group(query, peer, mac) != "default"
            || self.config.mdns.is_some() && mdns::is_local(query)
        {
            return None;
        }
        if let Some(reply) = self.cache.lock().unwrap().get(query).filter(|reply| {
            self.config.dns64.is_none() || wire::dns64_a_query(query, reply).is_none()
        }) {
            if tcp || reply.len() <= wire::udp_limit(query) {
                self.hits.fetch_add(1, Ordering::Relaxed);
                return Some(reply);
            }
        }
        if self.config.stale_refresh {
            if let Some(reply) = self.cache.lock().unwrap().get_stale(query).filter(|reply| {
                self.config.dns64.is_none() || wire::dns64_a_query(query, reply).is_none()
            }) {
                if tcp || reply.len() <= wire::udp_limit(query) {
                    if let Some(key) = wire::cache_key(query).map(<[u8]>::to_vec) {
                        let mut refreshing = self.refreshing.lock().unwrap();
                        if refreshing.len() < 32 && refreshing.insert(key.clone()) {
                            let state = Arc::clone(self);
                            let request = query.to_vec();
                            thread::spawn(move || {
                                let _ = state.resolve_planned(&request, tcp, peer, mac, None, None);
                                state.refreshing.lock().unwrap().remove(&key);
                            });
                        }
                    }
                    self.hits.fetch_add(1, Ordering::Relaxed);
                    return Some(reply);
                }
            }
        }
        None
    }

    fn local_address_reply(&self, query: &[u8], address: IpAddr) -> Vec<u8> {
        let address = match (self.config.dns64, address) {
            (Some(prefix), IpAddr::V4(ip)) if wire::dns64_eligible(query) => {
                prefix.embed(ip).map(IpAddr::V6).unwrap_or(address)
            }
            _ => address,
        };
        wire::ensure_opt(query, wire::address_reply(query, address))
    }

    fn query_group(
        &self,
        query: &[u8],
        peer: IpAddr,
        mac: Option<neighbors::Mac>,
        profile: Option<usize>,
    ) -> &str {
        profile
            .and_then(|index| self.config.extra_listens[index].group.as_deref())
            .unwrap_or_else(|| self.config.routes.group(query, peer, mac))
    }

    fn forward_plan(
        &self,
        query: &[u8],
        peer: IpAddr,
        mac: Option<neighbors::Mac>,
        profile: Option<usize>,
    ) -> ForwardPlan {
        let name = self.query_group(query, peer, mac, profile);
        let cacheable_route =
            profile.is_none() && name == "default" && self.config.ecs.iter().all(Option::is_none);
        let group = &self.upstream_groups[name];
        let count = group.indices.len();
        let candidates = if count == 1 {
            // A sole upstream is always tried, even during its retry window.
            Candidates::One([group.indices[0]])
        } else {
            let offset = group.next.fetch_add(1, Ordering::Relaxed);
            let now = Instant::now();
            let mut choices: Vec<usize> = (0..count)
                .map(|index| group.indices[(offset.wrapping_add(index)) % count])
                .filter(|&index| self.upstream_health[index].lock().unwrap().retry_after <= now)
                .collect();
            if choices.is_empty() {
                let earliest = group
                    .indices
                    .iter()
                    .copied()
                    .min_by_key(|&index| self.upstream_health[index].lock().unwrap().retry_after)
                    .unwrap();
                choices.push(earliest);
            }
            Candidates::Many(choices)
        };
        ForwardPlan {
            candidates,
            cacheable_route,
            pending: None,
        }
    }

    fn start_udp(
        &self,
        query: &[u8],
        peer: IpAddr,
        mac: Option<neighbors::Mac>,
        profile: Option<usize>,
    ) -> Option<ForwardPlan> {
        if self.config.mdns.is_some() && mdns::is_local(query) {
            return None;
        }
        let mut plan = self.forward_plan(query, peer, mac, profile);
        if let Upstream::Udp(address) = self.config.upstreams[plan.candidates.as_slice()[0]] {
            // Queries that need an ECS rewrite take the ordinary worker path.
            if matches!(
                wire::prepare_ecs(query, self.config.ecs),
                Some(Cow::Borrowed(_))
            ) {
                let idle = self.udp_handoff.lock().unwrap().take();
                plan.pending = udp::start(query, address, self.config.timeout, idle, false).ok();
            }
        }
        Some(plan)
    }

    fn resolve_planned(
        &self,
        query: &[u8],
        tcp: bool,
        peer: IpAddr,
        mac: Option<neighbors::Mac>,
        profile: Option<usize>,
        plan: Option<ForwardPlan>,
    ) -> Vec<u8> {
        if let Some((network, interface)) = self.config.mdns {
            if mdns::is_local(query) {
                if !peer.is_loopback() && !network.contains(peer) {
                    return wire::ensure_opt(query, wire::error_reply(query, 5));
                }
                let reply = mdns::resolve(query, network, interface, self.config.timeout)
                    .unwrap_or_else(|| wire::error_reply(query, 2));
                let reply = wire::ensure_opt(query, reply);
                return if !tcp && reply.len() > wire::udp_limit(query) {
                    wire::truncated_reply(query)
                } else {
                    reply
                };
            }
        }
        let ForwardPlan {
            candidates,
            cacheable_route,
            mut pending,
        } = plan.unwrap_or_else(|| self.forward_plan(query, peer, mac, profile));
        let candidates = candidates.as_slice();
        let udp_limit = if tcp {
            usize::MAX
        } else {
            wire::udp_limit(query)
        };
        for (attempt, &index) in candidates.iter().enumerate() {
            let result = match pending.take() {
                Some(pending) => self.complete_udp(query, index, pending),
                None => self.forward(query, index, tcp),
            };
            #[cfg(debug_assertions)]
            if let Err(error) = &result {
                eprintln!("upstream error: {error}");
            }
            let error_reason = result.as_ref().err().map(upstream_error_kind);
            if let Ok(mut reply) = result {
                if !wire::matching_reply(query, &reply) {
                    self.fail_upstream(index, "mismatch");
                    continue;
                }
                match self.config.ip_policy.filter(query, &mut reply) {
                    ip_policy::Decision::Accept => {}
                    ip_policy::Decision::Retry => {
                        self.upstream_health[index].lock().unwrap().attempted();
                        continue;
                    }
                    ip_policy::Decision::NxDomain => {
                        self.upstream_health[index].lock().unwrap().attempted();
                        self.blocked.fetch_add(1, Ordering::Relaxed);
                        return wire::ensure_opt(query, wire::error_reply(query, 3));
                    }
                }
                if reply[3] & 0x0f == 2 {
                    self.fail_upstream(index, "servfail");
                    if self.config.retry_servfail && attempt + 1 < candidates.len() {
                        continue;
                    }
                } else {
                    let recovered = self.upstream_health[index].lock().unwrap().succeeded();
                    if recovered {
                        self.record_event(index, "upstream_recovered", "none");
                    }
                }
                if reply.len() > udp_limit {
                    return wire::truncated_reply(query);
                }
                let a_query = self
                    .config
                    .dns64
                    .and_then(|_| wire::dns64_a_query(query, &reply));
                let reply = if let (Some(prefix), Some(a_query)) = (self.config.dns64, a_query) {
                    if let Ok(mut a_reply) = self.forward(&a_query, index, tcp) {
                        if wire::matching_reply(&a_query, &a_reply) {
                            match self.config.ip_policy.filter(&a_query, &mut a_reply) {
                                ip_policy::Decision::Accept => {}
                                ip_policy::Decision::Retry => continue,
                                ip_policy::Decision::NxDomain => {
                                    self.blocked.fetch_add(1, Ordering::Relaxed);
                                    return wire::ensure_opt(query, wire::error_reply(query, 3));
                                }
                            }
                            if let Some(mut synthesized) =
                                wire::dns64_answer(query, &reply, &a_query, &a_reply, prefix)
                            {
                                match self.config.ip_policy.filter(query, &mut synthesized) {
                                    ip_policy::Decision::Accept => reply = synthesized,
                                    ip_policy::Decision::Retry => continue,
                                    ip_policy::Decision::NxDomain => {
                                        self.blocked.fetch_add(1, Ordering::Relaxed);
                                        return wire::ensure_opt(
                                            query,
                                            wire::error_reply(query, 3),
                                        );
                                    }
                                }
                            }
                        }
                    }
                    reply
                } else {
                    if cacheable_route {
                        self.cache.lock().unwrap().put(query, &reply);
                    }
                    reply
                };
                let reply = wire::ensure_opt(query, reply);
                if reply.len() > udp_limit {
                    return wire::truncated_reply(query);
                }
                return reply;
            }
            self.fail_upstream(index, error_reason.unwrap_or("io"));
        }
        self.failures.fetch_add(1, Ordering::Relaxed);
        if cacheable_route && self.config.stale_seconds > 0 {
            if let Some(reply) = self.cache.lock().unwrap().get_stale(query) {
                return reply;
            }
        }
        wire::ensure_opt(query, wire::error_reply(query, 2))
    }

    fn forward(&self, query: &[u8], index: usize, tcp: bool) -> io::Result<Vec<u8>> {
        let forwarded = wire::prepare_ecs(query, self.config.ecs)
            .ok_or_else(|| io::Error::other("invalid EDNS client subnet"))?;
        let reply = self.exchange(&forwarded, index, tcp)?;
        wire::clean_ecs_reply(query, &forwarded, reply)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "malformed upstream EDNS"))
    }

    fn complete_udp(
        &self,
        query: &[u8],
        index: usize,
        pending: udp::Pending,
    ) -> io::Result<Vec<u8>> {
        let (mut reply, idle) = pending.receive(query)?;
        *self.udp_handoff.lock().unwrap() = idle;
        if reply.len() >= 4 && reply[2] & 2 != 0 {
            reply = self.forward_tcp(query, self.config.upstreams[index].address())?;
        }
        wire::clean_ecs_reply(query, query, reply)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "malformed upstream EDNS"))
    }

    fn exchange(&self, query: &[u8], index: usize, tcp: bool) -> io::Result<Vec<u8>> {
        let timeout = self.config.timeout;
        match &self.config.upstreams[index] {
            Upstream::Udp(address) if !tcp => self.forward_udp(query, *address),
            Upstream::Udp(address) | Upstream::Tcp(address) => self.forward_tcp(query, *address),
            Upstream::Dot(route) => tls::dot(
                query,
                (route.address, self.config.proxy),
                &route.host,
                timeout,
                Arc::clone(self.tls_config.as_ref().unwrap()),
                &self.tls_pools[index],
            ),
            Upstream::Doh(route) => tls::doh(
                query,
                (route.address, self.config.proxy),
                &route.host,
                &route.path,
                timeout,
                Arc::clone(self.tls_config.as_ref().unwrap()),
                &self.tls_pools[index],
            ),
            upstream @ (Upstream::Doq(route) | Upstream::Doh3(route)) => {
                self.quic.as_ref().unwrap().exchange(
                    query,
                    route,
                    if matches!(upstream, Upstream::Doq(_)) {
                        quic::Protocol::Doq
                    } else {
                        quic::Protocol::Doh3
                    },
                    timeout,
                    &self.quic_pools[index],
                )
            }
        }
    }

    fn fail_upstream(&self, index: usize, reason: &'static str) {
        let first = {
            let mut health = self.upstream_health[index].lock().unwrap();
            let first = health.failures == 0;
            health.failed(reason);
            first
        };
        if first {
            self.record_event(index, "upstream_failed", reason);
        }
    }

    fn record_event(&self, index: usize, kind: &'static str, reason: &'static str) {
        let capacity = self.config.event_log_entries;
        if capacity == 0 {
            return;
        }
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let mut events = self.events.lock().unwrap();
        if events.len() >= capacity {
            events.pop_front();
        }
        events.push_back(RunEvent {
            timestamp,
            upstream: index + 1,
            kind,
            reason,
        });
    }

    fn forward_udp(&self, query: &[u8], upstream: SocketAddr) -> io::Result<Vec<u8>> {
        let reply = udp::exchange(query, upstream, self.config.timeout)?;
        if reply.len() >= 4 && reply[2] & 2 != 0 {
            return self.forward_tcp(query, upstream);
        }
        Ok(reply)
    }

    fn forward_tcp(&self, query: &[u8], upstream: SocketAddr) -> io::Result<Vec<u8>> {
        let mut socket = proxy::connect(upstream, self.config.proxy, self.config.timeout)?;
        socket.write_all(&(query.len() as u16).to_be_bytes())?;
        socket.write_all(query)?;
        let mut length = [0; 2];
        socket.read_exact(&mut length)?;
        let mut reply = vec![0; u16::from_be_bytes(length) as usize];
        socket.read_exact(&mut reply)?;
        Ok(reply)
    }
}

fn bucket_json(buckets: &[Bucket], current: u64, label: &str, enabled: bool) -> String {
    let mut body = format!("{{\"enabled\":{enabled},\"{label}\":[");
    if enabled {
        for offset in (0..buckets.len()).rev() {
            let period = current.saturating_sub(offset as u64);
            let slot = buckets[period as usize % buckets.len()];
            let count = if slot.period == period { slot.count } else { 0 };
            if offset != buckets.len() - 1 {
                body.push(',');
            }
            let _ = write!(body, "{{\"period\":{period},\"queries\":{count}}}");
        }
    }
    body.push_str("]}");
    body
}

fn control_response(mut stream: TcpStream, state: &State) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(1)))?;
    stream.set_write_timeout(Some(Duration::from_secs(1)))?;
    let mut request = [0u8; 2048];
    let mut used = 0;
    while used < request.len() {
        let count = stream.read(&mut request[used..])?;
        if count == 0 {
            break;
        }
        used += count;
        if request[..used]
            .windows(4)
            .any(|window| window == b"\r\n\r\n")
        {
            break;
        }
    }
    let first = request[..used]
        .split(|byte| *byte == b'\n')
        .next()
        .unwrap_or(&[]);
    let first = first.strip_suffix(b"\r").unwrap_or(first);
    let (status, body) = match first {
        b"POST /v1/cache/flush HTTP/1.0" | b"POST /v1/cache/flush HTTP/1.1" => {
            let _checkpoint = state.checkpoint_write.lock().unwrap();
            let (cleared, snapshot) = {
                let mut cache = state.cache.lock().unwrap();
                let cleared = cache.clear();
                let snapshot = state.config.cache_file.as_ref().map(|_| cache.snapshot());
                (cleared, snapshot)
            };
            if let (Some(path), Some(data)) = (&state.config.cache_file, snapshot) {
                match write_cache_snapshot(path, &data) {
                    Ok(()) => ("200 OK", format!("{{\"cleared\":{cleared}}}")),
                    Err(_) => (
                        "503 Service Unavailable",
                        format!("{{\"cleared\":{cleared},\"error\":\"checkpoint_failed\"}}"),
                    ),
                }
            } else {
                ("200 OK", format!("{{\"cleared\":{cleared}}}"))
            }
        }
        b"POST /v1/log/clear HTTP/1.0" | b"POST /v1/log/clear HTTP/1.1" => {
            let mut events = state.events.lock().unwrap();
            let cleared = events.len();
            events.clear();
            ("200 OK", format!("{{\"cleared\":{cleared}}}"))
        }
        b"GET /health HTTP/1.0" | b"GET /health HTTP/1.1" => (
            "200 OK",
            String::from("{\"status\":\"ok\",\"product\":\"DigitalWRT DNS\"}"),
        ),
        b"GET /stats HTTP/1.0" | b"GET /stats HTTP/1.1" => (
            "200 OK",
            format!(
                "{{\"queries\":{},\"cache_hits\":{},\"failures\":{}}}",
                state.queries.load(Ordering::Relaxed),
                state.hits.load(Ordering::Relaxed),
                state.failures.load(Ordering::Relaxed)
            ),
        ),
        b"GET /v1/metrics HTTP/1.0" | b"GET /v1/metrics HTTP/1.1" => {
            let completed = state.completed.load(Ordering::Relaxed);
            let cache_hits = state.hits.load(Ordering::Relaxed);
            let queries = state.queries.load(Ordering::Relaxed);
            (
                "200 OK",
                format!(
                    "{{\"queries\":{queries},\"completed\":{completed},\"cache_hits\":{cache_hits},\"blocked\":{},\"failures\":{},\"average_duration_us\":{},\"cache_hit_rate_basis_points\":{},\"request_windows\":{}}}",
                    state.blocked.load(Ordering::Relaxed),
                    state.failures.load(Ordering::Relaxed),
                    state.total_duration_us.load(Ordering::Relaxed) / completed.max(1),
                    cache_hits.saturating_mul(10_000) / completed.max(1),
                    state.request_windows.as_ref().map(|windows| windows.lock().unwrap().json()).unwrap_or_default()
                ),
            )
        }
        b"GET /v1/top/domains HTTP/1.0" | b"GET /v1/top/domains HTTP/1.1" => {
            let analytics = state.analytics.lock().unwrap();
            let mut rows = analytics.domains.iter().collect::<Vec<_>>();
            rows.sort_unstable_by(|a, b| b.1.count.cmp(&a.1.count).then_with(|| a.0.cmp(b.0)));
            let mut body = format!(
                "{{\"capacity\":{},\"tracked\":{},\"approximate\":true,\"domains\":[",
                state.config.analytics_entries,
                rows.len()
            );
            for (index, (domain, estimate)) in rows.into_iter().take(10).enumerate() {
                if index > 0 {
                    body.push(',');
                }
                let _ = write!(
                    body,
                    "{{\"domain\":\"{domain}\",\"queries\":{},\"error\":{}}}",
                    estimate.count, estimate.error
                );
            }
            body.push_str("]}");
            ("200 OK", body)
        }
        b"GET /v1/top/clients HTTP/1.0" | b"GET /v1/top/clients HTTP/1.1" => {
            let analytics = state.analytics.lock().unwrap();
            let mut rows = analytics.clients.iter().collect::<Vec<_>>();
            rows.sort_unstable_by(|a, b| b.1.count.cmp(&a.1.count).then_with(|| a.0.cmp(b.0)));
            let mut body = format!(
                "{{\"capacity\":{},\"tracked\":{},\"approximate\":true,\"clients\":[",
                state.config.analytics_entries,
                rows.len()
            );
            for (index, (client, estimate)) in rows.into_iter().take(10).enumerate() {
                if index > 0 {
                    body.push(',');
                }
                let _ = write!(
                    body,
                    "{{\"client\":\"{client}\",\"queries\":{},\"error\":{}}}",
                    estimate.count, estimate.error
                );
            }
            body.push_str("]}");
            ("200 OK", body)
        }
        b"GET /v1/stats/hourly HTTP/1.0" | b"GET /v1/stats/hourly HTTP/1.1" => {
            let current = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs()
                / 3_600;
            let buckets = state.buckets.lock().unwrap();
            (
                "200 OK",
                bucket_json(&buckets.hours, current, "hourly", state.config.time_buckets),
            )
        }
        b"GET /v1/stats/daily HTTP/1.0" | b"GET /v1/stats/daily HTTP/1.1" => {
            let current = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap_or_default()
                .as_secs()
                / 86_400;
            let buckets = state.buckets.lock().unwrap();
            (
                "200 OK",
                bucket_json(&buckets.days, current, "daily", state.config.time_buckets),
            )
        }
        b"GET /v1/status HTTP/1.0" | b"GET /v1/status HTTP/1.1" => {
            let cache_entries = state.cache.lock().unwrap().items.len();
            (
                "200 OK",
                format!(
                    "{{\"product\":\"DigitalWRT DNS\",\"version\":\"{}\",\"uptime_seconds\":{},\"queries\":{},\"cache_hits\":{},\"failures\":{},\"cache_entries\":{},\"cache_capacity\":{},\"upstreams\":{}}}",
                    env!("CARGO_PKG_VERSION"),
                    state.started.elapsed().as_secs(),
                    state.queries.load(Ordering::Relaxed),
                    state.hits.load(Ordering::Relaxed),
                    state.failures.load(Ordering::Relaxed),
                    cache_entries,
                    state.config.cache_entries,
                    state.config.upstreams.len()
                ),
            )
        }
        b"GET /v1/upstreams HTTP/1.0" | b"GET /v1/upstreams HTTP/1.1" => {
            let mut body = String::from("{\"upstreams\":[");
            for (index, upstream) in state.config.upstreams.iter().enumerate() {
                if index > 0 {
                    body.push(',');
                }
                let kind = match upstream {
                    Upstream::Udp(_) => "plain",
                    Upstream::Tcp(_) => "tcp",
                    Upstream::Dot(_) => "dot",
                    Upstream::Doh(_) => "doh",
                    Upstream::Doq(_) => "doq",
                    Upstream::Doh3(_) => "doh3",
                };
                let health = state.upstream_health[index].lock().unwrap();
                let _ = write!(
                    body,
                    "{{\"transport\":\"{}\",\"address\":\"{}\",\"group\":\"{}\",\"attempts\":{},\"successes\":{},\"failures\":{},\"last_error\":\"{}\",\"cooldown_ms\":{}}}",
                    kind,
                    upstream.address(),
                    state.config.upstream_groups[index],
                    health.attempts,
                    health.successes,
                    health.total_failures,
                    health.last_error,
                    health.retry_after.saturating_duration_since(Instant::now()).as_millis()
                );
            }
            body.push_str("]}");
            ("200 OK", body)
        }
        b"GET /v1/audit HTTP/1.0" | b"GET /v1/audit HTTP/1.1" => {
            let mut view = state
                .audit
                .as_ref()
                .map(audit::Audit::snapshot)
                .unwrap_or_else(|| serde_json::json!({"enabled": false, "entries": []}));
            if let Some(firewall) = &state.firewall {
                view["firewall"] = firewall.status();
            }
            ("200 OK", view.to_string())
        }
        b"GET /v1/log HTTP/1.0" | b"GET /v1/log HTTP/1.1" => {
            let events = state.events.lock().unwrap();
            let mut body = format!(
                "{{\"capacity\":{},\"events\":[",
                state.config.event_log_entries
            );
            for (index, event) in events.iter().rev().take(100).enumerate() {
                if index > 0 {
                    body.push(',');
                }
                let _ = write!(
                    body,
                    "{{\"timestamp\":{},\"upstream\":{},\"kind\":\"{}\",\"reason\":\"{}\"}}",
                    event.timestamp, event.upstream, event.kind, event.reason
                );
            }
            body.push_str("]}");
            ("200 OK", body)
        }
        b"GET /v1/queries HTTP/1.0" | b"GET /v1/queries HTTP/1.1" => {
            let history = state.history.lock().unwrap();
            let mut body = format!(
                "{{\"capacity\":{},\"queries\":[",
                state.config.query_log_entries
            );
            for (index, event) in history.iter().rev().take(100).enumerate() {
                if index > 0 {
                    body.push(',');
                }
                let _ = write!(
                    body,
                    "{{\"timestamp\":{},\"client\":\"{}\",\"domain\":\"{}\",\"qtype\":{},\"rcode\":{},\"duration_us\":{}}}",
                    event.timestamp,
                    event.client,
                    event.domain,
                    event.qtype,
                    event.rcode,
                    event.duration_us
                );
            }
            body.push_str("]}");
            ("200 OK", body)
        }
        _ => ("404 Not Found", String::from("{\"error\":\"not_found\"}")),
    };
    let header = format!("HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n", body.len());
    stream.write_all(header.as_bytes())?;
    stream.write_all(body.as_bytes())
}

struct UdpJob {
    query: Vec<u8>,
    client: SocketAddr,
    mac: Option<neighbors::Mac>,
    started: Instant,
    socket: Arc<UdpSocket>,
    plan: Option<Box<ForwardPlan>>,
    profile: Option<usize>,
}

fn serve_udp(
    socket: Arc<UdpSocket>,
    state: Arc<State>,
    sender: mpsc::SyncSender<UdpJob>,
    profile: Option<usize>,
) -> io::Result<()> {
    let mut buffer = [0; 4096];
    loop {
        let (size, client) = socket.recv_from(&mut buffer)?;
        let started = Instant::now();
        state.queries.fetch_add(1, Ordering::Relaxed);
        let mac = state.client_mac(client.ip());
        if let Some(reply) = state.resolve_fast(&buffer[..size], false, client.ip(), mac, profile) {
            state.record_query(&buffer[..size], &reply, client, started, profile);
            let _ = socket.send_to(&reply, client);
            continue;
        }
        let queued = state.udp_pending.fetch_add(1, Ordering::Relaxed);
        let query = &buffer[..size];
        // Start an eligible upstream before waking its worker when capacity is available.
        let plan = if queued < state.config.workers {
            state
                .start_udp(query, client.ip(), mac, profile)
                .map(Box::new)
        } else {
            None
        };
        let job = UdpJob {
            query: query.to_vec(),
            client,
            mac,
            started,
            socket: Arc::clone(&socket),
            plan,
            profile,
        };
        match sender.try_send(job) {
            Ok(()) => {}
            Err(mpsc::TrySendError::Full(_)) => {
                state.udp_pending.fetch_sub(1, Ordering::Relaxed);
                let reply = wire::ensure_opt(query, wire::error_reply(query, 2));
                state.record_query(query, &reply, client, started, profile);
                let _ = socket.send_to(&reply, client);
            }
            Err(mpsc::TrySendError::Disconnected(_)) => {
                state.udp_pending.fetch_sub(1, Ordering::Relaxed);
                return Err(io::Error::new(
                    io::ErrorKind::BrokenPipe,
                    "DNS workers stopped",
                ));
            }
        }
    }
}

type TcpJob = (TcpStream, Option<usize>);

fn tcp_workers(state: &Arc<State>) -> mpsc::SyncSender<TcpJob> {
    let (sender, receiver) = mpsc::sync_channel::<TcpJob>(64);
    let receiver = Arc::new(Mutex::new(receiver));
    for _ in 0..state.config.workers {
        let state = Arc::clone(state);
        let receiver = Arc::clone(&receiver);
        thread::spawn(move || loop {
            let socket = receiver.lock().unwrap().recv();
            let Ok((mut socket, profile)) = socket else {
                break;
            };
            let Ok(client) = socket.peer_addr() else {
                continue;
            };
            let _ = socket.set_read_timeout(Some(state.config.timeout));
            let _ = socket.set_write_timeout(Some(state.config.timeout));
            loop {
                let mut length = [0; 2];
                if socket.read_exact(&mut length).is_err() {
                    break;
                }
                let size = u16::from_be_bytes(length) as usize;
                if size < 12 {
                    break;
                }
                let mut query = vec![0; size];
                if socket.read_exact(&mut query).is_err() {
                    break;
                }
                let started = Instant::now();
                let reply = state.resolve(&query, true, client.ip(), profile);
                state.record_query(&query, &reply, client, started, profile);
                if socket
                    .write_all(&(reply.len() as u16).to_be_bytes())
                    .is_err()
                    || socket.write_all(&reply).is_err()
                {
                    break;
                }
            }
        });
    }
    sender
}

fn main() -> io::Result<()> {
    let check_only = env::args().nth(1).as_deref() == Some("--check-config");
    let mut config = if check_only {
        Config::parse_args(env::args().skip(2))
    } else {
        Config::parse()
    }
    .map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
    let inbound_config = config.inbound.tls()?;
    if check_only {
        println!("configuration valid");
        return Ok(());
    }
    let primary = Arc::new(UdpSocket::bind(config.listen)?);
    let mut udp_sockets = Vec::new();
    let mut tcp_listeners = vec![(TcpListener::bind(config.listen)?, None)];
    for (index, listener) in config.extra_listens.iter().enumerate() {
        let profile = listener.group.as_ref().map(|_| index);
        udp_sockets.push((Arc::new(UdpSocket::bind(listener.address)?), profile));
        tcp_listeners.push((TcpListener::bind(listener.address)?, profile));
    }
    let control = config.control_listen.map(TcpListener::bind).transpose()?;
    let rules = RuleIndex::new(std::mem::take(&mut config.rules));
    let upstream_health = (0..config.upstreams.len())
        .map(|_| Mutex::new(UpstreamHealth::new()))
        .collect();
    let tls_config = if config
        .upstreams
        .iter()
        .any(|upstream| !matches!(upstream, Upstream::Udp(_) | Upstream::Tcp(_)))
    {
        Some(tls::config(config.tls_ca_der.as_deref())?)
    } else {
        None
    };
    let tls_pools = (0..config.upstreams.len())
        .map(|_| tls::Pool::new(config.workers))
        .collect();
    let quic_ipv4 = config
        .upstreams
        .iter()
        .any(|u| u.is_quic() && u.address().is_ipv4());
    let quic_ipv6 = config
        .upstreams
        .iter()
        .any(|u| u.is_quic() && u.address().is_ipv6());
    let quic = if quic_ipv4 || quic_ipv6 {
        Some(quic::Quic::new(
            tls_config.as_ref().unwrap(),
            quic_ipv4,
            quic_ipv6,
        )?)
    } else {
        None
    };
    let quic_pools = (0..config.upstreams.len())
        .map(|_| quic::Pool::default())
        .collect();
    let mut cache = Cache::new(config.cache_entries, config.ttl_min, config.stale_seconds);
    // A previous snapshot might contain unfiltered answers. Keep it untouched for rollback.
    if config.ip_policy.is_active() || config.ecs.iter().any(Option::is_some) {
        config.cache_file = None;
    }
    if let Some(path) = &config.cache_file {
        if let Ok(metadata) = fs::metadata(path) {
            if metadata.len() <= MAX_CACHE_FILE as u64 {
                if let Ok(data) = fs::read(path) {
                    if let Err(error) = cache.restore(&data) {
                        eprintln!("cache checkpoint ignored: {error}");
                        cache =
                            Cache::new(config.cache_entries, config.ttl_min, config.stale_seconds);
                    }
                }
            }
        }
    }
    let mut upstream_groups = HashMap::<String, UpstreamGroup>::new();
    for (index, group) in config.upstream_groups.iter().enumerate() {
        upstream_groups
            .entry(group.clone())
            .or_default()
            .indices
            .push(index);
    }
    let audit = config
        .audit_file
        .clone()
        .map(|path| audit::Audit::start(path, config.audit_file_limit_kib, config.audit_archives))
        .transpose()?;
    let firewall = firewall::Writer::start(
        std::mem::take(&mut config.firewall),
        config.mapped_firewall_rules,
    )?;
    let neighbors = config
        .mac_interface
        .clone()
        .filter(|_| config.routes.uses_mac())
        .map(neighbors::Neighbors::start)
        .transpose()?;
    let state = Arc::new(State {
        cache: Mutex::new(cache),
        checkpoint_write: Mutex::new(()),
        config,
        rules,
        upstream_groups,
        audit,
        neighbors,
        firewall,
        upstream_health,
        tls_config,
        tls_pools,
        quic,
        quic_pools,
        queries: AtomicU64::new(0),
        request_windows: control
            .as_ref()
            .map(|_| Mutex::new(request_windows::RequestWindows::new())),
        completed: AtomicU64::new(0),
        hits: AtomicU64::new(0),
        blocked: AtomicU64::new(0),
        failures: AtomicU64::new(0),
        total_duration_us: AtomicU64::new(0),
        started: Instant::now(),
        history: Mutex::new(VecDeque::new()),
        events: Mutex::new(VecDeque::new()),
        analytics: Mutex::new(Analytics::default()),
        buckets: Mutex::new(TimeBuckets::default()),
        refreshing: Mutex::new(HashSet::new()),
        udp_pending: AtomicUsize::new(0),
        udp_handoff: Mutex::new(None),
    });
    let _inbound = inbound_config
        .map(|config| inbound::start(&state.config.inbound, config, Arc::clone(&state)))
        .transpose()?;
    for socket in std::iter::once(&primary).chain(udp_sockets.iter().map(|(socket, _)| socket)) {
        eprintln!(
            "DigitalWRT DNS engine listening on {}",
            socket.local_addr()?
        );
    }
    if let Some(path) = state.config.cache_file.clone() {
        let state = Arc::clone(&state);
        let interval = Duration::from_secs(state.config.cache_checkpoint_seconds);
        thread::spawn(move || loop {
            thread::sleep(interval);
            let _checkpoint = state.checkpoint_write.lock().unwrap();
            let snapshot = state.cache.lock().unwrap().snapshot();
            if let Err(error) = write_cache_snapshot(&path, &snapshot) {
                eprintln!("cache checkpoint failed: {error}");
            }
        });
    }
    if let Some(listener) = control {
        let sampler = Arc::clone(&state);
        thread::Builder::new()
            .name("dns-request-stats".into())
            .stack_size(128 * 1024)
            .spawn(move || {
                let Some(windows) = sampler.request_windows.as_ref() else {
                    return;
                };
                loop {
                    let elapsed = sampler.started.elapsed();
                    thread::sleep(
                        Duration::from_secs(elapsed.as_secs() + 1).saturating_sub(elapsed),
                    );
                    let second = sampler.started.elapsed().as_secs() as usize;
                    windows
                        .lock()
                        .unwrap()
                        .sample(second, sampler.queries.load(Ordering::Relaxed));
                }
            })?;
        let state = Arc::clone(&state);
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let _ = control_response(stream, &state);
            }
        });
    }
    let (sender, receiver) = mpsc::sync_channel::<UdpJob>(256);
    let receiver = Arc::new(Mutex::new(receiver));
    for _ in 0..state.config.workers {
        let state = Arc::clone(&state);
        let receiver = Arc::clone(&receiver);
        thread::spawn(move || loop {
            let job = receiver.lock().unwrap().recv();
            let Ok(UdpJob {
                query,
                client,
                mac,
                started,
                socket,
                plan,
                profile,
            }) = job
            else {
                break;
            };
            let reply = state.resolve_planned(
                &query,
                false,
                client.ip(),
                mac,
                profile,
                plan.map(|plan| *plan),
            );
            let _ = socket.send_to(&reply, client);
            state.record_query(&query, &reply, client, started, profile);
            state.udp_pending.fetch_sub(1, Ordering::Relaxed);
        });
    }
    let tcp_pool = Arc::new(OnceLock::new());
    for (listener, profile) in tcp_listeners {
        let tcp_pool = Arc::clone(&tcp_pool);
        let state = Arc::clone(&state);
        thread::spawn(move || {
            for socket in listener.incoming().flatten() {
                // Start one shared pool when the first inbound TCP client arrives.
                let sender = tcp_pool.get_or_init(|| tcp_workers(&state));
                let _ = sender.try_send((socket, profile));
            }
        });
    }
    for (socket, profile) in udp_sockets {
        let state = Arc::clone(&state);
        let sender = sender.clone();
        thread::spawn(move || {
            if let Err(error) = serve_udp(socket, state, sender, profile) {
                eprintln!("extra UDP listener stopped: {error}");
            }
        });
    }
    serve_udp(primary, state, sender, None)
}

#[cfg(test)]
mod tests {
    use super::{
        add_hosts, bucket_json, upstream_error_kind, wire, Bucket, Cache, Rule, RuleAction,
        RuleIndex,
    };
    use std::io;
    use std::time::{Duration, Instant};

    #[test]
    fn upstream_errors_have_fixed_non_sensitive_categories() {
        for (kind, expected) in [
            (io::ErrorKind::TimedOut, "timeout"),
            (io::ErrorKind::ConnectionReset, "connection_closed"),
            (io::ErrorKind::UnexpectedEof, "connection_closed"),
            (io::ErrorKind::ConnectionRefused, "refused"),
            (io::ErrorKind::InvalidData, "protocol"),
        ] {
            assert_eq!(upstream_error_kind(&io::Error::from(kind)), expected);
        }
    }

    #[test]
    fn time_bucket_rollover_does_not_reuse_old_count() {
        let mut buckets = [Bucket::default(); 24];
        buckets[100 % 24] = Bucket {
            period: 100,
            count: 7,
        };
        let stale = bucket_json(&buckets, 124, "hourly", true);
        assert!(stale.ends_with("{\"period\":124,\"queries\":0}]}"));
        buckets[124 % 24] = Bucket {
            period: 124,
            count: 3,
        };
        let current = bucket_json(&buckets, 124, "hourly", true);
        assert!(current.ends_with("{\"period\":124,\"queries\":3}]}"));
    }

    #[test]
    fn domain_rules_match_exact_and_suffix_only() {
        let exact = RuleIndex::new(vec![Rule::new("EXAMPLE.com", RuleAction::Block).unwrap()]);
        assert!(matches!(
            exact.find(b"\x07example\x03com\x00"),
            Some(RuleAction::Block)
        ));
        assert!(exact.find(b"\x03www\x07example\x03com\x00").is_none());
        let suffix = RuleIndex::new(vec![Rule::new(".example.com", RuleAction::Block).unwrap()]);
        assert!(matches!(
            suffix.find(b"\x03www\x07example\x03com\x00"),
            Some(RuleAction::Block)
        ));
        assert!(suffix.find(b"\x0anotexample\x03com\x00").is_none());
        assert!(suffix.find(b"\x0cxxxx\x07example\x03com\x00").is_none());
        assert!(Rule::new("bad domain", RuleAction::Block).is_err());
    }

    #[test]
    fn hosts_parser_accepts_aliases_and_rejects_bad_rows() {
        let mut rules = Vec::new();
        add_hosts(
            "# local names\n192.0.2.7 host.example alias.example # note\n2001:db8::7 host.example\n",
            &mut rules,
        )
        .unwrap();
        let index = RuleIndex::new(rules);
        for name in [
            b"\x04host\x07example\x00".as_slice(),
            b"\x05alias\x07example\x00".as_slice(),
        ] {
            assert!(matches!(
                index.find(name),
                Some(RuleAction::Hosts { ipv4: Some(_), .. })
            ));
        }
        assert!(matches!(
            index.find(b"\x04host\x07example\x00"),
            Some(RuleAction::Hosts { ipv6: Some(_), .. })
        ));
        assert!(add_hosts("192.0.2.7", &mut Vec::new()).is_err());
        assert!(add_hosts("not-an-ip host.example", &mut Vec::new()).is_err());
        assert!(add_hosts("192.0.2.7 bad domain", &mut Vec::new()).is_ok());
    }

    #[test]
    fn indexed_rules_preserve_first_match_precedence() {
        let index = RuleIndex::new(vec![
            Rule::new(".example.com", RuleAction::Block).unwrap(),
            Rule::new(
                "www.example.com",
                RuleAction::Address("192.0.2.1".parse().unwrap()),
            )
            .unwrap(),
        ]);
        assert!(matches!(
            index.find(b"\x03www\x07EXAMPLE\x03com\x00"),
            Some(RuleAction::Block)
        ));
        let index = RuleIndex::new(vec![
            Rule::new(
                "www.example.com",
                RuleAction::Address("192.0.2.1".parse().unwrap()),
            )
            .unwrap(),
            Rule::new(".example.com", RuleAction::Block).unwrap(),
        ]);
        assert!(matches!(
            index.find(b"\x03www\x07example\x03com\x00"),
            Some(RuleAction::Address(_))
        ));
    }

    #[test]
    fn expired_entries_leave_no_fifo_growth() {
        let query = [
            0x12, 0x34, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, b'a', 0, 0, 1, 0, 1,
        ];
        let reply = wire::address_reply(&query, "192.0.2.7".parse().unwrap());
        let mut cache = Cache::new(1, 0, 0);
        cache.put(&query, &reply);
        let key = wire::cache_key(&query).unwrap();
        cache.items.get_mut(key).unwrap().inserted = Instant::now() - Duration::from_secs(61);
        assert!(cache.get(&query).is_none());
        assert!(cache.order.is_empty());
        assert!(cache.items.is_empty());
    }
}

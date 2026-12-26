mod wire;

use std::collections::{HashMap, VecDeque};
use std::env;
use std::io::{self, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const MAX_PACKET: usize = 65_535;

#[derive(Clone)]
struct Config {
    listen: SocketAddr,
    upstreams: Vec<SocketAddr>,
    workers: usize,
    cache_entries: usize,
    timeout: Duration,
    rules: Vec<Rule>,
}

#[derive(Clone)]
enum RuleAction {
    Address(IpAddr),
    Block,
}

#[derive(Clone)]
struct Rule {
    domain: String,
    include_subdomains: bool,
    action: RuleAction,
}

impl Rule {
    fn new(domain: &str, action: RuleAction) -> Result<Self, String> {
        let include_subdomains = domain.starts_with('.');
        let domain = domain
            .trim_start_matches('.')
            .trim_end_matches('.')
            .to_ascii_lowercase();
        if domain.is_empty()
            || domain.len() > 253
            || domain.split('.').any(|label| {
                label.is_empty()
                    || label.len() > 63
                    || !label
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
            })
        {
            return Err("invalid rule domain".into());
        }
        Ok(Self {
            domain,
            include_subdomains,
            action,
        })
    }

    fn matches(&self, domain: &str) -> bool {
        domain == self.domain
            || (self.include_subdomains
                && domain
                    .strip_suffix(&self.domain)
                    .is_some_and(|prefix| prefix.ends_with('.')))
    }
}

impl Config {
    fn parse() -> Result<Self, String> {
        let mut config = Self {
            listen: "127.0.0.1:5353".parse().unwrap(),
            upstreams: Vec::new(),
            workers: 4,
            cache_entries: 512,
            timeout: Duration::from_millis(1500),
            rules: Vec::new(),
        };
        let mut args = env::args().skip(1);
        while let Some(flag) = args.next() {
            let value = args
                .next()
                .ok_or_else(|| format!("missing value for {flag}"))?;
            match flag.as_str() {
                "--listen" => {
                    config.listen = value.parse().map_err(|_| "invalid listen address")?
                }
                "--upstream" => config
                    .upstreams
                    .push(value.parse().map_err(|_| "invalid upstream address")?),
                "--workers" => {
                    config.workers = value.parse().map_err(|_| "invalid worker count")?
                }
                "--cache-entries" => {
                    config.cache_entries = value.parse().map_err(|_| "invalid cache size")?
                }
                "--timeout-ms" => {
                    config.timeout =
                        Duration::from_millis(value.parse().map_err(|_| "invalid timeout")?)
                }
                "--address" => {
                    let (domain, ip) = value
                        .split_once('=')
                        .ok_or("address rule must be domain=IP")?;
                    let address = ip.parse().map_err(|_| "invalid address rule IP")?;
                    config
                        .rules
                        .push(Rule::new(domain, RuleAction::Address(address))?);
                }
                "--block" => config.rules.push(Rule::new(&value, RuleAction::Block)?),
                _ => return Err(format!("unknown option {flag}")),
            }
        }
        if config.upstreams.is_empty()
            || !(1..=32).contains(&config.workers)
            || config.cache_entries > 16_384
            || config.timeout.as_millis() < 50
            || config.timeout.as_millis() > 30_000
            || config.upstreams.contains(&config.listen)
        {
            return Err(
                "specify --upstream IP:port; workers 1..32, cache 0..16384, timeout 50..30000ms"
                    .into(),
            );
        }
        Ok(config)
    }
}

struct Entry {
    response: Vec<u8>,
    ttl_offsets: Vec<usize>,
    inserted: Instant,
    expires: Instant,
}

struct Cache {
    items: HashMap<Vec<u8>, Entry>,
    order: VecDeque<Vec<u8>>,
    capacity: usize,
}

impl Cache {
    fn new(capacity: usize) -> Self {
        Self {
            items: HashMap::new(),
            order: VecDeque::new(),
            capacity,
        }
    }

    fn get(&mut self, query: &[u8]) -> Option<Vec<u8>> {
        let key = wire::cache_key(query)?;
        let entry = self.items.get(&key)?;
        if Instant::now() >= entry.expires {
            self.items.remove(&key);
            self.order.retain(|entry_key| entry_key != &key);
            return None;
        }
        let mut reply = entry.response.clone();
        reply[..2].copy_from_slice(&query[..2]);
        let elapsed = entry.inserted.elapsed().as_secs().min(u32::MAX as u64) as u32;
        for &offset in &entry.ttl_offsets {
            let initial = u32::from_be_bytes(reply[offset..offset + 4].try_into().unwrap());
            reply[offset..offset + 4]
                .copy_from_slice(&initial.saturating_sub(elapsed).to_be_bytes());
        }
        Some(reply)
    }

    fn put(&mut self, query: &[u8], reply: &[u8]) {
        if self.capacity == 0 || reply.len() > 4096 {
            return;
        }
        let Some(key) = wire::cache_key(query) else {
            return;
        };
        let Some((ttl, offsets)) = wire::cacheable_reply(query, reply) else {
            return;
        };
        if !self.items.contains_key(&key) {
            while self.items.len() >= self.capacity {
                if let Some(old) = self.order.pop_front() {
                    self.items.remove(&old);
                } else {
                    break;
                }
            }
            self.order.push_back(key.clone());
        }
        self.items.insert(
            key,
            Entry {
                response: reply.to_vec(),
                ttl_offsets: offsets,
                inserted: Instant::now(),
                expires: Instant::now() + Duration::from_secs(ttl as u64),
            },
        );
    }
}

struct State {
    config: Config,
    cache: Mutex<Cache>,
    next_upstream: AtomicUsize,
    queries: AtomicU64,
    hits: AtomicU64,
    failures: AtomicU64,
}

impl State {
    fn resolve(&self, query: &[u8], tcp: bool) -> Vec<u8> {
        self.queries.fetch_add(1, Ordering::Relaxed);
        if !wire::valid_query(query) {
            return wire::error_reply(query, 1);
        }
        if let Some((domain, _, _)) = wire::question(query) {
            if let Some(rule) = self.config.rules.iter().find(|rule| rule.matches(&domain)) {
                return match &rule.action {
                    RuleAction::Block => wire::error_reply(query, 3),
                    RuleAction::Address(address) => wire::address_reply(query, *address),
                };
            }
        }
        if let Some(reply) = self.cache.lock().unwrap().get(query) {
            if tcp || reply.len() <= wire::udp_limit(query) {
                self.hits.fetch_add(1, Ordering::Relaxed);
                return reply;
            }
        }
        let offset = self.next_upstream.fetch_add(1, Ordering::Relaxed);
        for index in 0..self.config.upstreams.len() {
            let upstream = self.config.upstreams[(offset + index) % self.config.upstreams.len()];
            let result = if tcp {
                self.forward_tcp(query, upstream)
            } else {
                self.forward_udp(query, upstream)
            };
            if let Ok(reply) = result {
                if !wire::matching_reply(query, &reply) {
                    continue;
                }
                if !tcp && reply.len() > wire::udp_limit(query) {
                    return wire::truncated_reply(query);
                }
                self.cache.lock().unwrap().put(query, &reply);
                return reply;
            }
        }
        self.failures.fetch_add(1, Ordering::Relaxed);
        wire::error_reply(query, 2)
    }

    fn forward_udp(&self, query: &[u8], upstream: SocketAddr) -> io::Result<Vec<u8>> {
        let bind = if upstream.is_ipv4() {
            "0.0.0.0:0"
        } else {
            "[::]:0"
        };
        let socket = UdpSocket::bind(bind)?;
        socket.connect(upstream)?;
        socket.set_read_timeout(Some(self.config.timeout))?;
        socket.set_write_timeout(Some(self.config.timeout))?;
        socket.send(query)?;
        let mut buffer = vec![0; MAX_PACKET];
        let size = socket.recv(&mut buffer)?;
        buffer.truncate(size);
        if buffer.len() >= 4 && buffer[2] & 2 != 0 {
            return self.forward_tcp(query, upstream);
        }
        Ok(buffer)
    }

    fn forward_tcp(&self, query: &[u8], upstream: SocketAddr) -> io::Result<Vec<u8>> {
        let mut socket = TcpStream::connect_timeout(&upstream, self.config.timeout)?;
        socket.set_read_timeout(Some(self.config.timeout))?;
        socket.set_write_timeout(Some(self.config.timeout))?;
        socket.write_all(&(query.len() as u16).to_be_bytes())?;
        socket.write_all(query)?;
        let mut length = [0; 2];
        socket.read_exact(&mut length)?;
        let mut reply = vec![0; u16::from_be_bytes(length) as usize];
        socket.read_exact(&mut reply)?;
        Ok(reply)
    }
}

fn main() -> io::Result<()> {
    let config = Config::parse().map_err(|e| io::Error::new(io::ErrorKind::InvalidInput, e))?;
    let udp = UdpSocket::bind(config.listen)?;
    let tcp = TcpListener::bind(config.listen)?;
    let state = Arc::new(State {
        cache: Mutex::new(Cache::new(config.cache_entries)),
        config,
        next_upstream: AtomicUsize::new(0),
        queries: AtomicU64::new(0),
        hits: AtomicU64::new(0),
        failures: AtomicU64::new(0),
    });
    eprintln!("DigitalWRT DNS engine listening on {}", udp.local_addr()?);
    let (sender, receiver) = mpsc::sync_channel::<(Vec<u8>, SocketAddr)>(256);
    let receiver = Arc::new(Mutex::new(receiver));
    for _ in 0..state.config.workers {
        let socket = udp.try_clone()?;
        let state = Arc::clone(&state);
        let receiver = Arc::clone(&receiver);
        thread::spawn(move || loop {
            let job = receiver.lock().unwrap().recv();
            let Ok((query, client)) = job else { break };
            let reply = state.resolve(&query, false);
            let _ = socket.send_to(&reply, client);
        });
    }
    let tcp_state = Arc::clone(&state);
    thread::spawn(move || {
        let (sender, receiver) = mpsc::sync_channel::<TcpStream>(64);
        let receiver = Arc::new(Mutex::new(receiver));
        for _ in 0..tcp_state.config.workers {
            let state = Arc::clone(&tcp_state);
            let receiver = Arc::clone(&receiver);
            thread::spawn(move || loop {
                let socket = receiver.lock().unwrap().recv();
                let Ok(mut socket) = socket else { break };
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
                    let reply = state.resolve(&query, true);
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
        for socket in tcp.incoming().flatten() {
            let _ = sender.try_send(socket);
        }
    });
    loop {
        let mut buffer = [0; 4096];
        let (size, client) = udp.recv_from(&mut buffer)?;
        if let Err(mpsc::TrySendError::Full((query, client))) =
            sender.try_send((buffer[..size].to_vec(), client))
        {
            let _ = udp.send_to(&wire::error_reply(&query, 2), client);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{wire, Cache, Rule, RuleAction};
    use std::time::{Duration, Instant};

    #[test]
    fn domain_rules_match_exact_and_suffix_only() {
        let exact = Rule::new("EXAMPLE.com", RuleAction::Block).unwrap();
        assert!(exact.matches("example.com"));
        assert!(!exact.matches("www.example.com"));
        let suffix = Rule::new(".example.com", RuleAction::Block).unwrap();
        assert!(suffix.matches("www.example.com"));
        assert!(!suffix.matches("notexample.com"));
        assert!(Rule::new("bad domain", RuleAction::Block).is_err());
    }

    #[test]
    fn expired_entries_leave_no_fifo_growth() {
        let query = [
            0x12, 0x34, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1, b'a', 0, 0, 1, 0, 1,
        ];
        let reply = wire::address_reply(&query, "192.0.2.7".parse().unwrap());
        let mut cache = Cache::new(1);
        cache.put(&query, &reply);
        let key = wire::cache_key(&query).unwrap();
        cache.items.get_mut(&key).unwrap().expires = Instant::now() - Duration::from_secs(1);
        assert!(cache.get(&query).is_none());
        assert!(cache.order.is_empty());
        assert!(cache.items.is_empty());
    }
}

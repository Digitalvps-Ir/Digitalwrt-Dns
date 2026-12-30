use std::collections::HashMap;
use std::io::{self, Read};
use std::net::{IpAddr, Ipv4Addr};
use std::os::fd::AsRawFd;

use socket2::{Domain, Protocol, Socket, Type};
use std::path::Path;
use std::process::{Command, Stdio};
use std::str::FromStr;
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::{Duration, Instant};

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Mac([u8; 6]);

impl FromStr for Mac {
    type Err = &'static str;

    fn from_str(value: &str) -> Result<Self, Self::Err> {
        let mut bytes = [0; 6];
        let parts: Vec<_> = value.split(':').collect();
        if parts.len() != bytes.len() || parts.iter().any(|part| part.len() != 2) {
            return Err("MAC address requires six hexadecimal octets");
        }
        for (byte, part) in bytes.iter_mut().zip(parts) {
            *byte = u8::from_str_radix(part, 16).map_err(|_| "invalid MAC address")?;
        }
        Self::unicast(bytes).ok_or("MAC address must be unicast")
    }
}

impl Mac {
    fn unicast(bytes: [u8; 6]) -> Option<Self> {
        (bytes != [0; 6] && bytes[0] & 1 == 0).then_some(Self(bytes))
    }
}

pub fn interface_name(value: &str) -> Result<String, &'static str> {
    if value.is_empty()
        || value.len() > 15
        || !value.as_bytes()[0].is_ascii_alphanumeric()
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
    {
        return Err("invalid LAN device name");
    }
    Ok(value.into())
}

pub fn ip_command() -> Option<&'static str> {
    ["/sbin/ip", "/usr/sbin/ip", "/usr/bin/ip"]
        .into_iter()
        .find(|path| Path::new(path).is_file())
}

type Snapshot = RwLock<Option<(Instant, HashMap<IpAddr, Mac>)>>;

pub struct Neighbors {
    v6_snapshot: Arc<Snapshot>,
    arp: Socket,
    interface: [libc::c_char; libc::IFNAMSIZ],
}

impl Neighbors {
    pub fn start(interface: String) -> io::Result<Self> {
        let program = ip_command().ok_or_else(|| io::Error::other("ip command is missing"))?;
        let initial = read(program, &interface)?;
        let snapshot = Arc::new(RwLock::new(Some((Instant::now(), initial))));
        let arp = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP))?;
        let mut name = [0; libc::IFNAMSIZ];
        for (dest, src) in name.iter_mut().zip(interface.bytes()) {
            *dest = src as libc::c_char;
        }
        let worker = Arc::clone(&snapshot);
        thread::Builder::new()
            .name("dns-neighbors".into())
            .spawn(move || loop {
                thread::sleep(Duration::from_secs(3));
                let refreshed = read(program, &interface)
                    .ok()
                    .map(|list| (Instant::now(), list));
                *worker.write().unwrap() = refreshed;
            })?;
        Ok(Self {
            v6_snapshot: snapshot,
            arp,
            interface: name,
        })
    }

    pub fn get(&self, address: IpAddr) -> Option<Mac> {
        let address = match address {
            IpAddr::V6(ip) => ip.to_ipv4_mapped().map(IpAddr::V4).unwrap_or(address),
            address => address,
        };
        if address.is_loopback() || address.is_unspecified() || address.is_multicast() {
            return None;
        }
        if let IpAddr::V4(address) = address {
            return self.get_arp(address);
        }
        let guard = self.v6_snapshot.read().unwrap();
        let (updated, list) = guard.as_ref()?;
        if updated.elapsed() > Duration::from_secs(10) {
            return None;
        }
        list.get(&address).copied()
    }

    fn get_arp(&self, address: Ipv4Addr) -> Option<Mac> {
        // A newly learned or replaced IPv4 neighbor must be visible before
        // the next periodic IPv6 refresh. SIOCGARP reads only this IP/device.
        const ATF_COM: libc::c_int = 0x02;
        // SAFETY: Linux arpreq consists of integer fields and byte arrays.
        let mut request: libc::arpreq = unsafe { std::mem::zeroed() };
        request.arp_dev = self.interface;
        request.arp_pa.sa_family = libc::AF_INET as libc::sa_family_t;
        // sockaddr_in stores the network-order IPv4 bytes after its port.
        for (dest, octet) in request.arp_pa.sa_data[2..6]
            .iter_mut()
            .zip(address.octets())
        {
            *dest = octet as libc::c_char;
        }
        // SAFETY: the socket is AF_INET and request has the SIOCGARP layout
        // and remains writable and live for the duration of the call.
        let found = unsafe { libc::ioctl(self.arp.as_raw_fd(), libc::SIOCGARP as _, &mut request) };
        if found < 0
            || request.arp_flags & ATF_COM == 0
            || request.arp_ha.sa_family != libc::ARPHRD_ETHER
        {
            return None;
        }
        let mut address = [0; 6];
        for (dest, src) in address.iter_mut().zip(request.arp_ha.sa_data) {
            *dest = src as u8;
        }
        Mac::unicast(address)
    }
}

fn read(program: &str, interface: &str) -> io::Result<HashMap<IpAddr, Mac>> {
    const LIMIT: u64 = 128 * 1024;
    let mut child = Command::new(program)
        .args(["-o", "neigh", "show", "dev", interface])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .spawn()?;
    let mut output = String::new();
    let result = child
        .stdout
        .take()
        .unwrap()
        .take(LIMIT + 1)
        .read_to_string(&mut output);
    if result.is_err() || output.len() as u64 > LIMIT {
        let _ = child.kill();
    }
    let status = child.wait()?;
    result?;
    if !status.success() || output.len() as u64 > LIMIT {
        return Err(io::Error::other("cannot read LAN neighbor table"));
    }
    Ok(parse(&output))
}

fn parse(output: &str) -> HashMap<IpAddr, Mac> {
    output
        .lines()
        .filter_map(|row| {
            let mut fields = row.split_ascii_whitespace();
            let address: IpAddr = fields.next()?.parse().ok()?;
            if address.is_loopback() || address.is_unspecified() || address.is_multicast() {
                return None;
            }
            fields.find(|field| *field == "lladdr")?;
            let mac = fields.next()?.parse().ok()?;
            if !fields.any(|field| {
                matches!(
                    field,
                    "REACHABLE" | "STALE" | "DELAY" | "PROBE" | "PERMANENT"
                )
            }) {
                return None;
            }
            Some((address, mac))
        })
        .filter(|(address, _)| address.is_ipv6())
        .take(1024)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_usable_neighbors_are_visible() {
        let addresses = parse(
            "192.0.2.3 lladdr 02:00:00:00:00:01 STALE\n\
                               192.0.2.4 lladdr 02:00:00:00:00:01 FAILED\n\
                               2001:db8::5 lladdr 02:00:00:00:00:02 router REACHABLE\n\
                               127.0.0.1 lladdr 02:00:00:00:00:01 PERMANENT\n\
                               192.0.2.6 lladdr 01:00:00:00:00:01 STALE",
        );
        assert_eq!(addresses.len(), 1);
    }
}

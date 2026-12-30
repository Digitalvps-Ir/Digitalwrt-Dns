use crate::{policy::Network, wire};
use socket2::{Domain, Protocol, Socket, Type};
use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::time::{Duration, Instant};

const DESTINATION: SocketAddr = SocketAddr::new(IpAddr::V4(Ipv4Addr::new(224, 0, 0, 251)), 5353);

pub fn is_local(query: &[u8]) -> bool {
    wire::question_name(query).is_some_and(|name| {
        let local = b"\x05local\0";
        let mut suffix = name;
        while let Some(&size) = suffix.first() {
            if suffix.eq_ignore_ascii_case(local) {
                return true;
            }
            if size == 0 {
                break;
            }
            let Some(rest) = suffix.get(usize::from(size) + 1..) else {
                break;
            };
            suffix = rest;
        }
        false
    })
}

pub fn resolve(
    query: &[u8],
    network: Network,
    interface: Ipv4Addr,
    timeout: Duration,
) -> Option<Vec<u8>> {
    let socket = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).ok()?;
    socket
        .bind(&SocketAddr::new(IpAddr::V4(interface), 0).into())
        .ok()?;
    socket.set_multicast_if_v4(&interface).ok()?;
    socket.set_multicast_ttl_v4(255).ok()?;
    let socket: UdpSocket = socket.into();
    let mut request = wire::question_only(query)?;
    getrandom::fill(&mut request[..2]).ok()?;
    request[2] = 0;
    request[3] = 0;
    socket.send_to(&request, DESTINATION).ok()?;
    let deadline = Instant::now() + timeout.min(Duration::from_millis(750));
    let mut packet = [0; 4096];
    loop {
        let remaining = deadline.checked_duration_since(Instant::now())?;
        socket.set_read_timeout(Some(remaining)).ok()?;
        let (size, peer) = socket.recv_from(&mut packet).ok()?;
        let reply = &mut packet[..size];
        if peer.port() == 5353
            && network.contains(peer.ip())
            && wire::matching_reply(&request, reply)
            && reply[3] & 15 == 0
            && reply[7] != 0
        {
            reply[..2].copy_from_slice(&query[..2]);
            reply[2] = 0x80 | (query[2] & 1);
            reply[3] = 0x80;
            wire::limit_ttl(reply, 10)?;
            return Some(reply.to_vec());
        }
    }
}

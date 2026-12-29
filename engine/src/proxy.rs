//! Bounded, unauthenticated TCP tunnels for upstream DNS transports.

use std::io::{self, Read, Write};
use std::net::{IpAddr, SocketAddr, TcpStream};
use std::time::Duration;

#[derive(Clone, Copy)]
pub enum Proxy {
    Socks5(SocketAddr),
    Http(SocketAddr),
}

impl Proxy {
    pub fn address(self) -> SocketAddr {
        match self {
            Self::Socks5(address) | Self::Http(address) => address,
        }
    }
}

pub fn connect(
    address: SocketAddr,
    proxy: Option<Proxy>,
    timeout: Duration,
) -> io::Result<TcpStream> {
    let destination = match proxy {
        Some(Proxy::Socks5(server) | Proxy::Http(server)) => server,
        None => address,
    };
    let mut stream = TcpStream::connect_timeout(&destination, timeout)?;
    stream.set_read_timeout(Some(timeout))?;
    stream.set_write_timeout(Some(timeout))?;
    match proxy {
        Some(Proxy::Socks5(_)) => socks5_connect(&mut stream, address)?,
        Some(Proxy::Http(_)) => http_connect(&mut stream, address)?,
        None => (),
    }
    Ok(stream)
}

fn bad_proxy() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "invalid proxy response")
}

fn socks5_connect(stream: &mut TcpStream, address: SocketAddr) -> io::Result<()> {
    stream.write_all(&[5, 1, 0])?;
    let mut method = [0; 2];
    stream.read_exact(&mut method)?;
    if method != [5, 0] {
        return Err(bad_proxy());
    }
    let mut request = vec![5, 1, 0];
    match address.ip() {
        IpAddr::V4(ip) => {
            request.push(1);
            request.extend_from_slice(&ip.octets());
        }
        IpAddr::V6(ip) => {
            request.push(4);
            request.extend_from_slice(&ip.octets());
        }
    }
    request.extend_from_slice(&address.port().to_be_bytes());
    stream.write_all(&request)?;
    let mut header = [0; 4];
    stream.read_exact(&mut header)?;
    if header[..3] != [5, 0, 0] {
        return Err(bad_proxy());
    }
    let remaining = match header[3] {
        1 => 4 + 2,
        4 => 16 + 2,
        3 => {
            let mut size = [0];
            stream.read_exact(&mut size)?;
            usize::from(size[0]) + 2
        }
        _ => return Err(bad_proxy()),
    };
    let mut bound = vec![0; remaining];
    stream.read_exact(&mut bound)?;
    Ok(())
}

fn http_connect(stream: &mut TcpStream, address: SocketAddr) -> io::Result<()> {
    let target = address.to_string();
    write!(
        stream,
        "CONNECT {target} HTTP/1.1\r\nHost: {target}\r\n\r\n"
    )?;
    let mut header = Vec::with_capacity(256);
    loop {
        if header.len() == 8192 {
            return Err(bad_proxy());
        }
        let mut byte = [0];
        stream.read_exact(&mut byte)?;
        header.push(byte[0]);
        if header.ends_with(b"\r\n\r\n") {
            break;
        }
    }
    let first_line = header
        .split(|byte| *byte == b'\n')
        .next()
        .unwrap_or_default();
    let accepted = first_line.starts_with(b"HTTP/1.1 200 ")
        || first_line.starts_with(b"HTTP/1.0 200 ")
        || first_line == b"HTTP/1.1 200\r"
        || first_line == b"HTTP/1.0 200\r";
    if !accepted {
        return Err(bad_proxy());
    }
    Ok(())
}

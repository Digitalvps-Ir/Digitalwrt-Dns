//! Certificate-verified DNS over TLS and HTTPS upstream transports.

use rustls::pki_types::{CertificateDer, ServerName};
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::fs;
use std::io::{self, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;

const MAX_HTTP_HEADERS: usize = 8_192;
const MAX_DNS_REPLY: usize = 65_535;
pub type TlsStream = StreamOwned<ClientConnection, TcpStream>;
pub struct Pool {
    streams: Mutex<Vec<TlsStream>>,
    limit: usize,
}

impl Pool {
    pub fn new(limit: usize) -> Self {
        Self {
            streams: Mutex::new(Vec::new()),
            limit,
        }
    }

    fn pop(&self) -> Option<TlsStream> {
        self.streams.lock().unwrap().pop()
    }

    fn recycle(&self, stream: TlsStream) {
        let mut available = self.streams.lock().unwrap();
        if available.len() < self.limit {
            available.push(stream);
        }
    }
}

pub fn config(extra_ca: Option<&Path>) -> io::Result<Arc<ClientConfig>> {
    let mut roots = RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
    if let Some(path) = extra_ca {
        let der = fs::read(path)?;
        roots
            .add(CertificateDer::from(der))
            .map_err(io::Error::other)?;
    }
    // The ring provider keeps the router build small; rustls marks it
    // deprecated because it does not yet include post-quantum key exchange.
    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(io::Error::other)?
        .with_root_certificates(roots)
        .with_no_client_auth();
    Ok(Arc::new(config))
}

fn connect(
    address: SocketAddr,
    host: &str,
    timeout: Duration,
    config: Arc<ClientConfig>,
) -> io::Result<TlsStream> {
    let socket = TcpStream::connect_timeout(&address, timeout)?;
    socket.set_read_timeout(Some(timeout))?;
    socket.set_write_timeout(Some(timeout))?;
    let name = ServerName::try_from(host.to_owned()).map_err(io::Error::other)?;
    let connection = ClientConnection::new(config, name).map_err(io::Error::other)?;
    Ok(StreamOwned::new(connection, socket))
}

pub fn dot(
    query: &[u8],
    address: SocketAddr,
    host: &str,
    timeout: Duration,
    config: Arc<ClientConfig>,
    pool: &Pool,
) -> io::Result<Vec<u8>> {
    if let Some(mut stream) = pool.pop() {
        if let Ok(reply) = dot_exchange(&mut stream, query) {
            pool.recycle(stream);
            return Ok(reply);
        }
    }
    let mut stream = connect(address, host, timeout, config)?;
    let reply = dot_exchange(&mut stream, query)?;
    pool.recycle(stream);
    Ok(reply)
}

fn dot_exchange(stream: &mut TlsStream, query: &[u8]) -> io::Result<Vec<u8>> {
    stream.write_all(&(query.len() as u16).to_be_bytes())?;
    stream.write_all(query)?;
    stream.flush()?;
    let mut length = [0; 2];
    stream.read_exact(&mut length)?;
    let size = u16::from_be_bytes(length) as usize;
    if size < 12 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "short DoT response",
        ));
    }
    let mut reply = vec![0; size];
    stream.read_exact(&mut reply)?;
    Ok(reply)
}

pub fn doh(
    query: &[u8],
    address: SocketAddr,
    host: &str,
    path: &str,
    timeout: Duration,
    config: Arc<ClientConfig>,
    pool: &Pool,
) -> io::Result<Vec<u8>> {
    if let Some(mut stream) = pool.pop() {
        if let Ok((reply, keep_alive)) = doh_exchange(&mut stream, query, host, path) {
            if keep_alive {
                pool.recycle(stream);
            }
            return Ok(reply);
        }
    }
    let mut stream = connect(address, host, timeout, config)?;
    let (reply, keep_alive) = doh_exchange(&mut stream, query, host, path)?;
    if keep_alive {
        pool.recycle(stream);
    }
    Ok(reply)
}

fn doh_exchange(
    stream: &mut TlsStream,
    query: &[u8],
    host: &str,
    path: &str,
) -> io::Result<(Vec<u8>, bool)> {
    let mut payload = query.to_vec();
    payload[..2].copy_from_slice(&0u16.to_be_bytes());
    let header = format!(
        "POST {path} HTTP/1.1\r\nHost: {host}\r\nContent-Type: application/dns-message\r\nAccept: application/dns-message\r\nAccept-Encoding: identity\r\nContent-Length: {}\r\nConnection: keep-alive\r\n\r\n",
        payload.len()
    );
    stream.write_all(header.as_bytes())?;
    stream.write_all(&payload)?;
    stream.flush()?;
    let mut reader = BufReader::new(stream);
    let mut header_budget = MAX_HTTP_HEADERS;
    let status = read_http_line(&mut reader, &mut header_budget)?;
    if !status.starts_with("HTTP/1.1 200 ") && !status.starts_with("HTTP/1.0 200 ") {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "non-200 DoH response",
        ));
    }
    let mut content_type = false;
    let mut content_length = None;
    let mut chunked = false;
    let mut connection_close = status.starts_with("HTTP/1.0");
    loop {
        let line = read_http_line(&mut reader, &mut header_budget)?;
        if line.is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            let value = value.trim();
            if name.eq_ignore_ascii_case("content-type") {
                content_type = value
                    .split(';')
                    .next()
                    .unwrap_or_default()
                    .trim()
                    .eq_ignore_ascii_case("application/dns-message");
            } else if name.eq_ignore_ascii_case("content-length") {
                content_length = value.parse::<usize>().ok();
            } else if name.eq_ignore_ascii_case("transfer-encoding") {
                chunked = value.eq_ignore_ascii_case("chunked");
            } else if name.eq_ignore_ascii_case("connection") {
                connection_close = value.eq_ignore_ascii_case("close");
            }
        }
    }
    if !content_type {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid DoH content type",
        ));
    }
    if chunked && content_length.is_some() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "ambiguous DoH framing",
        ));
    }
    let mut reply = if chunked {
        decode_chunked(&mut reader)?
    } else {
        let length = content_length.ok_or_else(|| {
            io::Error::new(io::ErrorKind::InvalidData, "missing DoH content length")
        })?;
        if !(12..=MAX_DNS_REPLY).contains(&length) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid DoH content length",
            ));
        }
        let mut body = vec![0; length];
        reader.read_exact(&mut body)?;
        body
    };
    if reply.len() < 12 || reply[..2] != [0, 0] {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid DoH DNS ID",
        ));
    }
    reply[..2].copy_from_slice(&query[..2]);
    Ok((reply, !connection_close))
}

fn read_http_line(reader: &mut impl Read, budget: &mut usize) -> io::Result<String> {
    let mut line = Vec::new();
    loop {
        if *budget == 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "DoH headers too large",
            ));
        }
        let mut byte = [0];
        reader.read_exact(&mut byte)?;
        *budget -= 1;
        line.push(byte[0]);
        if line.ends_with(b"\r\n") {
            break;
        }
    }
    line.truncate(line.len() - 2);
    String::from_utf8(line)
        .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "invalid DoH header"))
}

fn decode_chunked(reader: &mut impl Read) -> io::Result<Vec<u8>> {
    let mut result = Vec::new();
    let mut budget = MAX_HTTP_HEADERS;
    loop {
        let line = read_http_line(reader, &mut budget)?;
        let length = line
            .split(';')
            .next()
            .and_then(|value| usize::from_str_radix(value, 16).ok())
            .ok_or_else(|| {
                io::Error::new(io::ErrorKind::InvalidData, "invalid DoH chunk length")
            })?;
        if length == 0 {
            // The final chunk is followed by a (possibly empty) trailer block.
            // Consume it before returning the TLS connection to the pool.
            while !read_http_line(reader, &mut budget)?.is_empty() {}
            break;
        }
        let Some(end) = result.len().checked_add(length) else {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid DoH chunk body",
            ));
        };
        if end > MAX_DNS_REPLY {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid DoH chunk body",
            ));
        }
        let start = result.len();
        result.resize(end, 0);
        reader.read_exact(&mut result[start..])?;
        let mut terminator = [0; 2];
        reader.read_exact(&mut terminator)?;
        if terminator != *b"\r\n" {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid DoH chunk terminator",
            ));
        }
    }
    Ok(result)
}

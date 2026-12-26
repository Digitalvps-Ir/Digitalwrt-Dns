//! Certificate-verified DNS over TLS and HTTPS upstream transports.

use rustls::pki_types::{CertificateDer, ServerName};
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::fs;
use std::io::{self, BufReader, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::sync::Arc;
use std::time::Duration;

const MAX_HTTP_HEADERS: usize = 8_192;
const MAX_DNS_REPLY: usize = 65_535;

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
) -> io::Result<StreamOwned<ClientConnection, TcpStream>> {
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
) -> io::Result<Vec<u8>> {
    let mut stream = connect(address, host, timeout, config)?;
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
) -> io::Result<Vec<u8>> {
    let mut stream = connect(address, host, timeout, config)?;
    let mut payload = query.to_vec();
    payload[..2].copy_from_slice(&0u16.to_be_bytes());
    let header = format!(
        "POST {path} HTTP/1.1\r\nHost: {host}\r\nContent-Type: application/dns-message\r\nAccept: application/dns-message\r\nAccept-Encoding: identity\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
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
    Ok(reply)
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
            break;
        }
        if result.len() + length > MAX_DNS_REPLY {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "invalid DoH chunk body",
            ));
        }
        let start = result.len();
        result.resize(start + length, 0);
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

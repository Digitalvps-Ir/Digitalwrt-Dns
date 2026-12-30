//! Outbound DoQ and DNS over HTTP/3, using verified TLS and bounded responses.
use bytes::{Buf, Bytes};
use quinn::{crypto::rustls::QuicClientConfig, ClientConfig, Connection, Endpoint, VarInt};
use std::io;
use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;
use tokio::{runtime::Runtime, sync::Mutex};

const DNS_MEDIA: &str = "application/dns-message";

#[derive(Clone, Copy)]
pub enum Protocol {
    Doq,
    Doh3,
}

pub struct Quic {
    runtime: Runtime,
    ipv4: Option<Endpoint>,
    ipv6: Option<Endpoint>,
    doq: ClientConfig,
    doh3: ClientConfig,
}

type HttpSender = h3::client::SendRequest<h3_quinn::OpenStreams, Bytes>;

#[derive(Clone)]
struct Session {
    connection: Connection,
    http: Option<HttpSender>,
}

#[derive(Default)]
pub struct Pool(Mutex<Option<Session>>);

fn protocol_error(error: impl std::fmt::Display) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, error.to_string())
}

impl Quic {
    pub fn new(tls: &rustls::ClientConfig, ipv4: bool, ipv6: bool) -> io::Result<Self> {
        fn client(tls: &rustls::ClientConfig, alpn: &[u8]) -> io::Result<ClientConfig> {
            let mut tls = tls.clone();
            tls.alpn_protocols = vec![alpn.to_vec()];
            let config = QuicClientConfig::try_from(tls).map_err(io::Error::other)?;
            let mut transport = quinn::TransportConfig::default();
            transport.max_idle_timeout(Some(VarInt::from_u32(30_000).into()));
            transport.max_concurrent_bidi_streams(VarInt::from_u32(0));
            transport.max_concurrent_uni_streams(VarInt::from_u32(if alpn == b"h3" {
                16
            } else {
                0
            }));
            transport.datagram_receive_buffer_size(None);
            transport.receive_window(VarInt::from_u32(512 * 1024));
            transport.stream_receive_window(VarInt::from_u32(96 * 1024));
            let mut client = ClientConfig::new(Arc::new(config));
            client.transport_config(Arc::new(transport));
            Ok(client)
        }
        let runtime = tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .enable_all()
            .build()?;
        let (ipv4, ipv6) = {
            let _context = runtime.enter();
            (
                ipv4.then(|| Endpoint::client(([0; 4], 0).into()))
                    .transpose()?,
                ipv6.then(|| Endpoint::client(([0; 8], 0).into()))
                    .transpose()?,
            )
        };
        Ok(Self {
            runtime,
            ipv4,
            ipv6,
            doq: client(tls, b"doq")?,
            doh3: client(tls, b"h3")?,
        })
    }

    async fn session(
        &self,
        upstream: &crate::SecureUpstream,
        protocol: Protocol,
        pool: &Pool,
    ) -> io::Result<Session> {
        let mut slot = pool.0.lock().await;
        if let Some(session) = slot
            .as_ref()
            .filter(|s| s.connection.close_reason().is_none())
        {
            return Ok(session.clone());
        }
        let address = upstream.address;
        let endpoint = if address.is_ipv4() {
            &self.ipv4
        } else {
            &self.ipv6
        };
        let config = match protocol {
            Protocol::Doq => &self.doq,
            Protocol::Doh3 => &self.doh3,
        };
        let connection = endpoint
            .as_ref()
            .ok_or_else(|| io::Error::other("missing QUIC endpoint"))?
            .connect_with(config.clone(), address, &upstream.host)
            .map_err(io::Error::other)?
            .await
            .map_err(|error| {
                let kind = match error {
                    quinn::ConnectionError::TimedOut => io::ErrorKind::TimedOut,
                    _ => io::ErrorKind::ConnectionAborted,
                };
                io::Error::new(kind, error)
            })?;
        let http = if matches!(protocol, Protocol::Doh3) {
            let mut builder = h3::client::builder();
            builder.max_field_section_size(8192);
            let (mut driver, sender) = builder
                .build(h3_quinn::Connection::new(connection.clone()))
                .await
                .map_err(protocol_error)?;
            tokio::spawn(async move { driver.wait_idle().await });
            Some(sender)
        } else {
            None
        };
        let session = Session { connection, http };
        *slot = Some(session.clone());
        Ok(session)
    }

    pub fn exchange(
        &self,
        query: &[u8],
        upstream: &crate::SecureUpstream,
        protocol: Protocol,
        timeout: Duration,
        pool: &Pool,
    ) -> io::Result<Vec<u8>> {
        self.runtime.block_on(async {
            tokio::time::timeout(timeout, async {
                let session = self.session(upstream, protocol, pool).await?;
                match session.http {
                    Some(sender) => {
                        doh3(
                            query,
                            upstream.address,
                            &upstream.host,
                            &upstream.path,
                            sender,
                        )
                        .await
                    }
                    None => doq(query, &session.connection).await,
                }
            })
            .await
            .map_err(|_| io::Error::new(io::ErrorKind::TimedOut, "QUIC query timed out"))?
        })
    }
}

async fn doq(query: &[u8], connection: &Connection) -> io::Result<Vec<u8>> {
    let mut message = crate::wire::without_keepalive(query)
        .ok_or_else(|| protocol_error("invalid DNS query options"))?;
    message[..2].fill(0);
    let (mut send, mut receive) = connection.open_bi().await.map_err(io::Error::other)?;
    send.write_all(&(message.len() as u16).to_be_bytes())
        .await
        .map_err(io::Error::other)?;
    send.write_all(&message).await.map_err(io::Error::other)?;
    send.finish().map_err(io::Error::other)?;
    // Read through FIN so a stream containing multiple responses is rejected.
    let mut reply = match receive.read_to_end(crate::MAX_PACKET + 2).await {
        Ok(reply) => reply,
        Err(error) => {
            if matches!(error, quinn::ReadToEndError::TooLong) {
                connection.close(VarInt::from_u32(2), b"oversized DoQ message");
            }
            return Err(protocol_error(error));
        }
    };
    if reply.len() < 14
        || reply[2..4] != [0, 0]
        || usize::from(u16::from_be_bytes([reply[0], reply[1]])) != reply.len() - 2
        || !crate::wire::matching_reply(&message, &reply[2..])
    {
        connection.close(VarInt::from_u32(2), b"invalid DoQ message");
        return Err(protocol_error("invalid DoQ reply"));
    }
    reply.drain(..2);
    reply[..2].copy_from_slice(&query[..2]);
    Ok(reply)
}

pub fn uri(
    address: SocketAddr,
    host: &str,
    path: &str,
) -> Result<http::Uri, http::uri::InvalidUri> {
    let authority = if address.port() == 443 {
        host.to_owned()
    } else {
        format!("{host}:{}", address.port())
    };
    format!("https://{authority}{path}").parse()
}

async fn doh3(
    query: &[u8],
    address: SocketAddr,
    host: &str,
    path: &str,
    mut sender: HttpSender,
) -> io::Result<Vec<u8>> {
    let request = http::Request::post(uri(address, host, path).map_err(protocol_error)?)
        .header(http::header::CONTENT_TYPE, DNS_MEDIA)
        .header(http::header::ACCEPT, DNS_MEDIA)
        .header(http::header::CONTENT_LENGTH, query.len())
        .body(())
        .map_err(protocol_error)?;
    let mut stream = sender.send_request(request).await.map_err(protocol_error)?;
    stream
        .send_data(Bytes::copy_from_slice(query))
        .await
        .map_err(protocol_error)?;
    stream.finish().await.map_err(protocol_error)?;
    let response = stream.recv_response().await.map_err(protocol_error)?;
    let content_type = response
        .headers()
        .get(http::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok());
    if !response.status().is_success()
        || !content_type.is_some_and(|value| value.trim().eq_ignore_ascii_case(DNS_MEDIA))
        || response
            .headers()
            .contains_key(http::header::CONTENT_ENCODING)
    {
        stream.stop_sending(h3::error::Code::H3_REQUEST_CANCELLED);
        return Err(protocol_error("upstream rejected DNS over HTTP/3"));
    }
    let mut reply = Vec::new();
    while let Some(mut chunk) = stream.recv_data().await.map_err(protocol_error)? {
        if chunk.remaining() > crate::MAX_PACKET - reply.len() {
            stream.stop_sending(h3::error::Code::H3_REQUEST_CANCELLED);
            return Err(protocol_error("oversized HTTP/3 DNS response"));
        }
        while chunk.has_remaining() {
            let bytes = chunk.chunk();
            reply.extend_from_slice(bytes);
            chunk.advance(bytes.len());
        }
    }
    Ok(reply)
}

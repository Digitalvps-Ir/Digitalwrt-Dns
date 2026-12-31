use crate::{policy::Network, wire, State};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use bytes::{Buf, Bytes};
use http::{header, Method, Request, Response, StatusCode};
use http_body_util::{BodyExt, Full, Limited};
use hyper::{body::Incoming, service::service_fn};
use hyper_util::rt::{TokioExecutor, TokioIo};
use rustls::{pki_types::CertificateDer, ServerConfig};
use std::io::{self, BufReader};
use std::net::{SocketAddr, TcpListener};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    runtime::Runtime,
    sync::Semaphore,
};
use tokio_rustls::TlsAcceptor;

const MEDIA: &str = "application/dns-message";
const REQUEST_LIMIT: usize = 4096;
const CONNECTION_LIMIT: usize = 32;
const SESSION_LIMIT: Duration = Duration::from_secs(60);

#[derive(Clone, Default)]
pub struct Settings {
    pub dot: Option<SocketAddr>,
    pub doh: Option<SocketAddr>,
    pub doq: Option<SocketAddr>,
    pub doh3: Option<SocketAddr>,
    pub cert: Option<PathBuf>,
    pub key: Option<PathBuf>,
    pub networks: Vec<Network>,
}

impl Settings {
    pub fn listeners(&self) -> impl Iterator<Item = SocketAddr> {
        [self.dot, self.doh, self.doq, self.doh3]
            .into_iter()
            .flatten()
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.listeners().any(|addr| addr.port() == 0) {
            return Err("encrypted listeners require an explicit nonzero port".into());
        }
        if self.listeners().any(|addr| !addr.ip().is_loopback()) && self.networks.is_empty() {
            return Err("non-loopback encrypted listeners require encrypted-allow networks".into());
        }
        if self.dot.is_some() && self.dot == self.doh || self.doq.is_some() && self.doq == self.doh3
        {
            return Err(
                "encrypted listeners using the same transport need different sockets".into(),
            );
        }
        if self.listeners().next().is_some() && (self.cert.is_none() || self.key.is_none()) {
            return Err(
                "encrypted listeners require a PEM certificate and a PEM private key".into(),
            );
        }
        Ok(())
    }

    fn accepts(&self, peer: SocketAddr) -> bool {
        peer.ip().is_loopback()
            || self
                .networks
                .iter()
                .any(|network| network.contains(peer.ip()))
    }

    pub fn tls(&self) -> io::Result<Option<ServerConfig>> {
        if self.listeners().next().is_none() {
            return Ok(None);
        }
        let cert = std::fs::File::open(self.cert.as_ref().unwrap())?;
        let key = std::fs::File::open(self.key.as_ref().unwrap())?;
        if cert.metadata()?.len() > 128 * 1024 || key.metadata()?.len() > 32 * 1024 {
            return Err(io::Error::other(
                "encrypted listener certificate or key is too large",
            ));
        }
        let certs = rustls_pemfile::certs(&mut BufReader::new(cert))
            .collect::<Result<Vec<CertificateDer<'static>>, _>>()?;
        let key = rustls_pemfile::private_key(&mut BufReader::new(key))?
            .ok_or_else(|| io::Error::other("encrypted listener requires a PEM private key"))?;
        #[allow(deprecated)]
        let provider = Arc::new(rustls::crypto::ring::default_provider());
        let config = ServerConfig::builder_with_provider(provider)
            .with_safe_default_protocol_versions()
            .map_err(io::Error::other)?
            .with_no_client_auth()
            .with_single_cert(certs, key)
            .map_err(io::Error::other)?;
        Ok(Some(config))
    }
}

#[derive(Clone)]
struct Context {
    state: Arc<State>,
    connections: Arc<Semaphore>,
    requests: Arc<Semaphore>,
}

impl Context {
    async fn resolve(&self, query: Vec<u8>, peer: SocketAddr) -> Option<Bytes> {
        let permit = Arc::clone(&self.requests).try_acquire_owned().ok()?;
        let state = Arc::clone(&self.state);
        tokio::task::spawn_blocking(move || {
            let _permit = permit;
            let started = Instant::now();
            let reply = state.resolve(&query, true, peer.ip(), None);
            state.record_query(&query, &reply, peer, started, None);
            Bytes::from(reply)
        })
        .await
        .ok()
    }
}

pub fn start(settings: &Settings, tls: ServerConfig, state: Arc<State>) -> io::Result<Runtime> {
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(1)
        .max_blocking_threads(state.config.workers)
        .enable_all()
        .build()?;
    let _guard = runtime.enter();
    let context = Context {
        requests: Arc::new(Semaphore::new(state.config.workers)),
        state,
        connections: Arc::new(Semaphore::new(CONNECTION_LIMIT)),
    };
    for (address, http) in [(settings.dot, false), (settings.doh, true)] {
        let Some(address) = address else { continue };
        let listener = TcpListener::bind(address)?;
        listener.set_nonblocking(true)?;
        let listener = tokio::net::TcpListener::from_std(listener)?;
        let mut config = tls.clone();
        config.alpn_protocols = if http {
            vec![b"h2".to_vec(), b"http/1.1".to_vec()]
        } else {
            vec![b"dot".to_vec()]
        };
        let acceptor = TlsAcceptor::from(Arc::new(config));
        let context = context.clone();
        let settings = settings.clone();
        runtime.spawn(async move {
            while let Ok((socket, peer)) = listener.accept().await {
                if !settings.accepts(peer) {
                    continue;
                }
                let Ok(permit) = Arc::clone(&context.connections).try_acquire_owned() else {
                    continue;
                };
                let acceptor = acceptor.clone();
                let context = context.clone();
                tokio::spawn(async move {
                    let _permit = permit;
                    let Ok(Ok(stream)) =
                        tokio::time::timeout(Duration::from_secs(5), acceptor.accept(socket)).await
                    else {
                        return;
                    };
                    if http {
                        let service = service_fn(|request| {
                            let context = context.clone();
                            async move {
                                Ok::<_, std::convert::Infallible>(
                                    https(request, context, peer).await,
                                )
                            }
                        });
                        let mut builder =
                            hyper_util::server::conn::auto::Builder::new(TokioExecutor::new());
                        builder.http2().max_concurrent_streams(16);
                        let _ = tokio::time::timeout(
                            SESSION_LIMIT,
                            builder.serve_connection(TokioIo::new(stream), service),
                        )
                        .await;
                    } else {
                        let _ =
                            tokio::time::timeout(SESSION_LIMIT, dot(stream, context, peer)).await;
                    }
                });
            }
        });
    }
    for (address, http) in [(settings.doq, false), (settings.doh3, true)] {
        let Some(address) = address else { continue };
        let mut config = tls.clone();
        config.alpn_protocols = vec![if http {
            b"h3".to_vec()
        } else {
            b"doq".to_vec()
        }];
        let crypto =
            quinn::crypto::rustls::QuicServerConfig::try_from(config).map_err(io::Error::other)?;
        let mut server = quinn::ServerConfig::with_crypto(Arc::new(crypto));
        let mut transport = quinn::TransportConfig::default();
        transport.max_concurrent_bidi_streams(16u8.into());
        transport.max_concurrent_uni_streams(if http { 16u8 } else { 0u8 }.into());
        transport.receive_window(quinn::VarInt::from_u32(262_144));
        transport.stream_receive_window(quinn::VarInt::from_u32(32_768));
        transport.datagram_receive_buffer_size(None);
        server.transport_config(Arc::new(transport));
        let endpoint = quinn::Endpoint::server(server, address)?;
        let context = context.clone();
        let settings = settings.clone();
        runtime.spawn(async move {
            while let Some(incoming) = endpoint.accept().await {
                let peer = incoming.remote_address();
                if !settings.accepts(peer) {
                    incoming.refuse();
                    continue;
                }
                let Ok(permit) = Arc::clone(&context.connections).try_acquire_owned() else {
                    incoming.refuse();
                    continue;
                };
                let context = context.clone();
                let settings = settings.clone();
                tokio::spawn(async move {
                    let _permit = permit;
                    let Ok(Ok(connection)) =
                        tokio::time::timeout(Duration::from_secs(5), incoming).await
                    else {
                        return;
                    };
                    let active = connection.clone();
                    if http {
                        let _ =
                            tokio::time::timeout(SESSION_LIMIT, h3(connection, context, settings))
                                .await;
                    } else {
                        let _ =
                            tokio::time::timeout(SESSION_LIMIT, doq(connection, context, settings))
                                .await;
                    }
                    active.close(0u8.into(), b"session ended");
                });
            }
        });
    }
    Ok(runtime)
}

async fn dot(
    mut stream: impl AsyncReadExt + AsyncWriteExt + Unpin,
    context: Context,
    peer: SocketAddr,
) -> io::Result<()> {
    for _ in 0..64 {
        let length = usize::from(stream.read_u16().await?);
        if !(12..=REQUEST_LIMIT).contains(&length) {
            break;
        }
        let mut query = vec![0; length];
        stream.read_exact(&mut query).await?;
        let Some(reply) = context.resolve(query, peer).await else {
            break;
        };
        stream.write_u16(reply.len() as u16).await?;
        stream.write_all(&reply).await?;
        stream.flush().await?;
    }
    Ok(())
}

async fn doq(
    connection: quinn::Connection,
    context: Context,
    settings: Settings,
) -> io::Result<()> {
    while let Ok((mut send, mut receive)) = connection.accept_bi().await {
        let context = context.clone();
        let connection = connection.clone();
        let peer = connection.remote_address();
        if !settings.accepts(peer) {
            connection.close(1u8.into(), b"source outside allowed networks");
            break;
        }
        tokio::spawn(async move {
            let work = async {
                let Ok(frame) = receive.read_to_end(REQUEST_LIMIT + 2).await else {
                    return;
                };
                if frame.len() < 14
                    || frame[2..4] != [0, 0]
                    || usize::from(u16::from_be_bytes([frame[0], frame[1]])) != frame.len() - 2
                    || !wire::valid_query(&frame[2..])
                    || wire::without_keepalive(&frame[2..])
                        .is_none_or(|query| query.len() != frame.len() - 2)
                {
                    connection.close(2u8.into(), b"invalid DNS over QUIC query");
                    return;
                }
                let Some(reply) = context.resolve(frame[2..].to_vec(), peer).await else {
                    let _ = send.reset(4u8.into());
                    return;
                };
                if send
                    .write_all(&(reply.len() as u16).to_be_bytes())
                    .await
                    .is_ok()
                    && send.write_all(&reply).await.is_ok()
                {
                    let _ = send.finish();
                }
            };
            let _ = tokio::time::timeout(Duration::from_secs(8), work).await;
        });
    }
    Ok(())
}

fn request_query(parts: &http::request::Parts) -> Result<Option<Vec<u8>>, StatusCode> {
    if parts.uri.path() != "/dns-query" {
        return Err(StatusCode::NOT_FOUND);
    }
    match parts.method {
        Method::POST => {
            if !parts
                .headers
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok())
                .is_some_and(|v| v.eq_ignore_ascii_case(MEDIA))
            {
                return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE);
            }
            Ok(None)
        }
        Method::GET => {
            let encoded = parts
                .uri
                .query()
                .and_then(|q| q.strip_prefix("dns="))
                .filter(|q| !q.contains('&') && q.len() <= REQUEST_LIMIT * 4 / 3 + 4)
                .ok_or(StatusCode::BAD_REQUEST)?;
            let query = URL_SAFE_NO_PAD
                .decode(encoded)
                .map_err(|_| StatusCode::BAD_REQUEST)?;
            Ok(Some(query))
        }
        _ => Err(StatusCode::METHOD_NOT_ALLOWED),
    }
}

async fn dns_http_reply(
    query: Vec<u8>,
    context: Context,
    peer: SocketAddr,
) -> Result<Bytes, StatusCode> {
    if query.len() > REQUEST_LIMIT {
        return Err(StatusCode::PAYLOAD_TOO_LARGE);
    }
    if !wire::valid_query(&query) {
        return Err(StatusCode::BAD_REQUEST);
    }
    context
        .resolve(query, peer)
        .await
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)
}

async fn https(
    request: Request<Incoming>,
    context: Context,
    peer: SocketAddr,
) -> Response<Full<Bytes>> {
    let (parts, body) = request.into_parts();
    let result = async {
        let query = match request_query(&parts)? {
            Some(query) => query,
            None => Limited::new(body, REQUEST_LIMIT)
                .collect()
                .await
                .map_err(|_| StatusCode::PAYLOAD_TOO_LARGE)?
                .to_bytes()
                .to_vec(),
        };
        dns_http_reply(query, context, peer).await
    }
    .await;
    response(result, Full::new)
}

fn response<T>(result: Result<Bytes, StatusCode>, body: impl FnOnce(Bytes) -> T) -> Response<T> {
    match result {
        Ok(bytes) => Response::builder()
            .header(header::CONTENT_TYPE, MEDIA)
            .header(header::CACHE_CONTROL, "no-store")
            .body(body(bytes))
            .unwrap(),
        Err(status) => Response::builder()
            .status(status)
            .body(body(Bytes::new()))
            .unwrap(),
    }
}

async fn h3(connection: quinn::Connection, context: Context, settings: Settings) -> io::Result<()> {
    let mut builder = h3::server::builder();
    builder.max_field_section_size(8192);
    let mut server = builder
        .build(h3_quinn::Connection::new(connection.clone()))
        .await
        .map_err(io::Error::other)?;
    while let Ok(Some(resolver)) = server.accept().await {
        let peer = connection.remote_address();
        if !settings.accepts(peer) {
            connection.close(1u8.into(), b"source outside allowed networks");
            break;
        }
        let context = context.clone();
        tokio::spawn(async move {
            let work = async {
                let Ok((request, mut stream)) = resolver.resolve_request().await else {
                    return;
                };
                let result = async {
                    let (parts, _) = request.into_parts();
                    let query = match request_query(&parts)? {
                        Some(query) => query,
                        None => {
                            let mut query = Vec::new();
                            while let Some(mut chunk) = stream
                                .recv_data()
                                .await
                                .map_err(|_| StatusCode::BAD_REQUEST)?
                            {
                                if chunk.remaining() > REQUEST_LIMIT - query.len() {
                                    stream.stop_sending(h3::error::Code::H3_REQUEST_CANCELLED);
                                    return Err(StatusCode::PAYLOAD_TOO_LARGE);
                                }
                                let size = chunk.remaining();
                                query.extend_from_slice(&chunk.copy_to_bytes(size));
                            }
                            query
                        }
                    };
                    dns_http_reply(query, context, peer).await
                }
                .await;
                let (parts, payload) = response(result, |bytes| bytes).into_parts();
                if stream
                    .send_response(Response::from_parts(parts, ()))
                    .await
                    .is_ok()
                {
                    if !payload.is_empty() {
                        let _ = stream.send_data(payload).await;
                    }
                    let _ = stream.finish().await;
                }
            };
            let _ = tokio::time::timeout(Duration::from_secs(8), work).await;
        });
    }
    Ok(())
}

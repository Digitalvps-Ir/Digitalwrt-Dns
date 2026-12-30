use socket2::{Domain, Protocol, Socket, Type};
use std::cell::{Cell, RefCell};
use std::io;
use std::mem::MaybeUninit;
use std::net::SocketAddr;
use std::os::fd::AsRawFd;
use std::time::Duration;

thread_local! {
    static IDLE: RefCell<Option<Channel>> = const { RefCell::new(None) };
    static IDS: Cell<(u64, u8)> = const { Cell::new((0, 0)) };
}

pub struct Channel {
    socket: Socket,
    ipv4: bool,
    timeout: Duration,
    resets_port: bool,
}

fn transaction_id() -> io::Result<[u8; 2]> {
    // Use four independent 16-bit words from each OS random draw.
    let (words, remaining) = match IDS.get() {
        (_, 0) => (getrandom::u64().map_err(io::Error::other)?, 4),
        batch => batch,
    };
    IDS.set((words >> 16, remaining - 1));
    Ok((words as u16).to_be_bytes())
}

impl Channel {
    fn new(upstream: SocketAddr, timeout: Duration) -> io::Result<Self> {
        let socket = Socket::new(
            Domain::for_address(upstream),
            Type::DGRAM,
            Some(Protocol::UDP),
        )?;
        socket.set_read_timeout(Some(timeout))?;
        Ok(Self {
            socket,
            ipv4: upstream.is_ipv4(),
            timeout,
            resets_port: false,
        })
    }

    fn reset(&mut self) -> bool {
        let address = libc::sockaddr {
            sa_family: libc::AF_UNSPEC as libc::sa_family_t,
            sa_data: [0; 14],
        };
        // The owned descriptor and the initialized address are valid for the call.
        let result = unsafe {
            libc::connect(
                self.socket.as_raw_fd(),
                &address,
                size_of::<libc::sockaddr>() as libc::socklen_t,
            )
        };
        if result != 0 {
            return false;
        }
        if !self.resets_port {
            // Check the kernel releases an implicitly bound source port on disconnect.
            // The socket is never explicitly bound, which would change that behavior.
            self.resets_port = self
                .socket
                .local_addr()
                .ok()
                .and_then(|address| address.as_socket())
                .is_some_and(|address| address.port() == 0);
        }
        self.resets_port
    }
}

pub struct Pending {
    channel: Channel,
    transaction: [u8; 2],
}

pub fn start(
    query: &[u8],
    upstream: SocketAddr,
    timeout: Duration,
    idle: Option<Channel>,
    wait_for_send: bool,
) -> io::Result<Pending> {
    let channel = match idle {
        Some(channel) if channel.ipv4 == upstream.is_ipv4() && channel.timeout == timeout => {
            channel
        }
        _ => Channel::new(upstream, timeout)?,
    };
    let socket = &channel.socket;
    // A connected UDP socket admits datagrams only from the selected upstream.
    // The kernel selects the ephemeral source port on implicit bind.
    socket.connect(&upstream.into())?;
    let transaction = transaction_id()?;
    let mut storage = [MaybeUninit::<u8>::uninit(); 4096];
    let request = storage
        .get_mut(..query.len())
        .filter(|request| request.len() >= 2)
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "invalid DNS request length"))?;
    for (byte, &value) in request.iter_mut().zip(query) {
        byte.write(value);
    }
    // The loop initialized every byte of this bounded slice.
    let request =
        unsafe { std::slice::from_raw_parts_mut(request.as_mut_ptr().cast::<u8>(), query.len()) };
    request[..2].copy_from_slice(&transaction);
    match socket.send_with_flags(request, libc::MSG_DONTWAIT) {
        Ok(_) => {}
        Err(error) if wait_for_send && error.kind() == io::ErrorKind::WouldBlock => {
            socket.set_write_timeout(Some(timeout))?;
            socket.send(request)?;
        }
        Err(error) => return Err(error),
    }
    Ok(Pending {
        channel,
        transaction,
    })
}

impl Pending {
    pub fn receive(mut self, query: &[u8]) -> io::Result<(Vec<u8>, Option<Channel>)> {
        let mut storage = [MaybeUninit::uninit(); crate::MAX_PACKET];
        let size = self.channel.socket.recv(&mut storage)?;
        // recv initialized exactly the returned prefix.
        let received = unsafe { std::slice::from_raw_parts(storage.as_ptr().cast::<u8>(), size) };
        if received.get(..2) != Some(&self.transaction) {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "upstream DNS ID differs",
            ));
        }
        let mut reply = received.to_vec();
        reply[..2].copy_from_slice(&query[..2]);
        // Closing the socket after any I/O error prevents reuse after timeouts.
        let idle = self.channel.reset().then_some(self.channel);
        Ok((reply, idle))
    }
}

pub fn exchange(query: &[u8], upstream: SocketAddr, timeout: Duration) -> io::Result<Vec<u8>> {
    let (reply, idle) = start(query, upstream, timeout, IDLE.take(), true)?.receive(query)?;
    IDLE.set(idle);
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::UdpSocket;

    #[test]
    fn reused_socket_releases_implicit_source_port() {
        let upstream = UdpSocket::bind("127.0.0.1:0").unwrap();
        let address = upstream.local_addr().unwrap();
        let mut channel = Channel::new(address, Duration::from_secs(1)).unwrap();
        for _ in 0..4 {
            channel.socket.connect(&address.into()).unwrap();
            assert_ne!(
                channel
                    .socket
                    .local_addr()
                    .unwrap()
                    .as_socket()
                    .unwrap()
                    .port(),
                0
            );
            assert!(channel.reset());
            assert_eq!(
                channel
                    .socket
                    .local_addr()
                    .unwrap()
                    .as_socket()
                    .unwrap()
                    .port(),
                0
            );
        }
    }
}

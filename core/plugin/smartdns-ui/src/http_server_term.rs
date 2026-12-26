//! Opt-in, authenticated web terminal. Each session runs the system login
//! program in a PTY; an API token alone never grants a root shell.

use futures::{SinkExt, StreamExt};
use hyper_tungstenite::{tungstenite::Message, HyperWebsocket};
use std::io;
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tokio::io::unix::AsyncFd;
use tokio::time::{sleep, Instant};

type Error = Box<dyn std::error::Error + Send + Sync + 'static>;
static TERMINAL_ACTIVE: AtomicBool = AtomicBool::new(false);
const MAX_INPUT: usize = 4096;
const IDLE_TIMEOUT: Duration = Duration::from_secs(600);

struct SessionSlot;

impl SessionSlot {
    fn acquire() -> Option<Self> {
        TERMINAL_ACTIVE
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| Self)
    }
}

impl Drop for SessionSlot {
    fn drop(&mut self) {
        TERMINAL_ACTIVE.store(false, Ordering::Release);
    }
}

struct LoginChild(libc::pid_t);

impl Drop for LoginChild {
    fn drop(&mut self) {
        unsafe {
            libc::kill(self.0, libc::SIGKILL);
            libc::waitpid(self.0, std::ptr::null_mut(), 0);
        }
    }
}

fn start_login() -> io::Result<(AsyncFd<OwnedFd>, LoginChild)> {
    let mut master = -1;
    let size = libc::winsize {
        ws_row: 24,
        ws_col: 80,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    let pid = unsafe { libc::forkpty(&mut master, std::ptr::null_mut(), std::ptr::null(), &size) };
    if pid < 0 {
        return Err(io::Error::last_os_error());
    }
    if pid == 0 {
        // Only async-signal-safe libc calls are permitted after fork in a
        // multi-threaded DNS process. BusyBox login asks for the root password.
        unsafe {
            for fd in 3..4096 {
                libc::close(fd);
            }
            const LOGIN: &[u8] = b"/bin/login\0";
            let argv = [LOGIN.as_ptr().cast(), std::ptr::null()];
            libc::execv(LOGIN.as_ptr().cast(), argv.as_ptr());
            libc::_exit(127);
        }
    }

    let child = LoginChild(pid);
    let flags = unsafe { libc::fcntl(master, libc::F_GETFL) };
    if flags < 0 || unsafe { libc::fcntl(master, libc::F_SETFL, flags | libc::O_NONBLOCK) } < 0 {
        unsafe { libc::close(master) };
        return Err(io::Error::last_os_error());
    }
    let fd = unsafe { OwnedFd::from_raw_fd(master) };
    // OwnedFd keeps the registered descriptor alive until AsyncFd is dropped.
    Ok((
        unsafe { AsyncFd::register(fd) }.map_err(io::Error::from)?,
        child,
    ))
}

async fn write_all(fd: &AsyncFd<OwnedFd>, mut bytes: &[u8]) -> io::Result<()> {
    while !bytes.is_empty() {
        let mut ready = fd.writable().await?;
        match ready.try_io(|inner| {
            let count = unsafe {
                libc::write(
                    inner.get_ref().as_raw_fd(),
                    bytes.as_ptr().cast(),
                    bytes.len(),
                )
            };
            if count < 0 {
                Err(io::Error::last_os_error())
            } else {
                Ok(count as usize)
            }
        }) {
            Ok(Ok(0)) => return Err(io::ErrorKind::WriteZero.into()),
            Ok(Ok(count)) => bytes = &bytes[count..],
            Ok(Err(err)) => return Err(err),
            Err(_) => continue,
        }
    }
    Ok(())
}

pub async fn serve_term(websocket: HyperWebsocket) -> Result<(), Error> {
    let mut websocket = websocket.await?;
    let _slot = match SessionSlot::acquire() {
        Some(slot) => slot,
        None => {
            websocket
                .send(Message::Text("A terminal session is already active".into()))
                .await?;
            websocket.close(None).await?;
            return Ok(());
        }
    };
    let (fd, _child) = start_login()?;
    let idle = sleep(IDLE_TIMEOUT);
    tokio::pin!(idle);

    loop {
        let mut output = [0u8; 4096];
        tokio::select! {
            _ = &mut idle => break,
            ready = fd.readable() => {
                let mut ready = ready?;
                let count = match ready.try_io(|inner| {
                    let count = unsafe {
                        libc::read(inner.get_ref().as_raw_fd(), output.as_mut_ptr().cast(), output.len())
                    };
                    if count < 0 { Err(io::Error::last_os_error()) } else { Ok(count as usize) }
                }) {
                    Ok(Ok(count)) => count,
                    Ok(Err(err)) if err.raw_os_error() == Some(libc::EIO) => break,
                    Ok(Err(err)) => return Err(err.into()),
                    Err(_) => continue,
                };
                if count == 0 { break; }
                let mut frame = Vec::with_capacity(count + 1);
                frame.push(0);
                frame.extend_from_slice(&output[..count]);
                websocket.send(Message::Binary(frame.into())).await?;
                idle.as_mut().reset(Instant::now() + IDLE_TIMEOUT);
            }
            message = websocket.next() => {
                let message = match message { Some(Ok(message)) => message, _ => break };
                let bytes: &[u8] = match &message {
                    Message::Text(text) => text.as_bytes(),
                    Message::Binary(data) if !data.is_empty() && data[0] == 0 => &data[1..],
                    Message::Binary(data) if data.len() == 5 && data[0] == 2 => {
                        let columns = u16::from_be_bytes([data[1], data[2]]);
                        let rows = u16::from_be_bytes([data[3], data[4]]);
                        if (20..=300).contains(&columns) && (10..=120).contains(&rows) {
                            let size = libc::winsize {
                                ws_row: rows, ws_col: columns, ws_xpixel: 0, ws_ypixel: 0,
                            };
                            unsafe { libc::ioctl(fd.get_ref().as_raw_fd(), libc::TIOCSWINSZ, &size) };
                        }
                        continue;
                    }
                    Message::Close(_) => break,
                    Message::Ping(_) | Message::Pong(_) => continue,
                    _ => continue,
                };
                if bytes.len() > MAX_INPUT { break; }
                write_all(&fd, bytes).await?;
                idle.as_mut().reset(Instant::now() + IDLE_TIMEOUT);
            }
        }
    }
    Ok(())
}

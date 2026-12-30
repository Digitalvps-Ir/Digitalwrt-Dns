use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;

const MAX_SIZE: u64 = 256 * 1024;

#[derive(Clone)]
pub struct Audit {
    path: PathBuf,
    sender: mpsc::SyncSender<String>,
    dropped: Arc<AtomicU64>,
    errors: Arc<AtomicU64>,
}

fn open(path: &Path, write: bool) -> io::Result<File> {
    let file = OpenOptions::new()
        .read(true)
        .append(write)
        .create(write)
        .mode(0o600)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)?;
    let metadata = file.metadata()?;
    if !metadata.is_file() || metadata.nlink() != 1 || metadata.mode() & 0o077 != 0 {
        return Err(io::Error::other(
            "audit requires a private regular file (0600)",
        ));
    }
    Ok(file)
}

impl Audit {
    pub fn start(path: PathBuf) -> io::Result<Self> {
        let file = open(&path, true)?;
        let mut size = file.metadata()?.len();
        let mut previous = path.as_os_str().to_os_string();
        previous.push(".1");
        let previous = PathBuf::from(previous);
        let (sender, receiver) = mpsc::sync_channel::<String>(256);
        let errors = Arc::new(AtomicU64::new(0));
        let failures = Arc::clone(&errors);
        let target = path.clone();
        thread::Builder::new()
            .name("dns-audit".into())
            .spawn(move || {
                let mut file = Some(file);
                while let Ok(line) = receiver.recv() {
                    let result = (|| -> io::Result<()> {
                        if size + line.len() as u64 + 1 > MAX_SIZE && file.is_some() {
                            fs::rename(&target, &previous)?;
                            file = None;
                            size = 0;
                        }
                        if file.is_none() {
                            file = Some(open(&target, true)?);
                        }
                        writeln!(file.as_mut().unwrap(), "{line}")?;
                        size += line.len() as u64 + 1;
                        Ok(())
                    })();
                    if result.is_err() {
                        failures.fetch_add(1, Ordering::Relaxed);
                    }
                }
            })?;
        Ok(Self {
            path,
            sender,
            dropped: Arc::new(AtomicU64::new(0)),
            errors,
        })
    }

    pub fn record(&self, entry: serde_json::Value) {
        if self.sender.try_send(entry.to_string()).is_err() {
            self.dropped.fetch_add(1, Ordering::Relaxed);
        }
    }

    pub fn snapshot(&self) -> serde_json::Value {
        let read = (|| -> io::Result<Vec<serde_json::Value>> {
            let mut file = open(&self.path, false)?;
            let offset = file.metadata()?.len().saturating_sub(32 * 1024);
            file.seek(SeekFrom::Start(offset))?;
            let mut buffer = String::new();
            file.take(32 * 1024).read_to_string(&mut buffer)?;
            Ok(buffer
                .lines()
                .rev()
                .take(100)
                .filter_map(|line| serde_json::from_str(line).ok())
                .collect())
        })();
        serde_json::json!({
            "enabled": true,
            "dropped": self.dropped.load(Ordering::Relaxed),
            "errors": self.errors.load(Ordering::Relaxed),
            "read_error": read.is_err(),
            "entries": read.unwrap_or_default(),
        })
    }
}

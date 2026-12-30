use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{mpsc, Arc};
use std::thread;

pub const DEFAULT_LIMIT_KIB: u64 = 256;
pub const DEFAULT_ARCHIVES: u8 = 1;
pub const MAX_ARCHIVES: u8 = 4;

#[derive(Clone)]
pub struct Audit {
    path: PathBuf,
    sender: mpsc::SyncSender<String>,
    dropped: Arc<AtomicU64>,
    errors: Arc<AtomicU64>,
    limit_kib: u64,
    archives: u8,
}

fn private_file(metadata: &fs::Metadata) -> bool {
    metadata.is_file() && metadata.nlink() == 1 && metadata.mode() & 0o077 == 0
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
    if !private_file(&metadata) {
        return Err(io::Error::other(
            "audit requires a private regular file (0600)",
        ));
    }
    Ok(file)
}

pub fn archive_path(path: &Path, index: u8) -> PathBuf {
    let mut archive = path.as_os_str().to_os_string();
    archive.push(format!(".{index}"));
    PathBuf::from(archive)
}

fn private_archive_exists(path: &Path) -> io::Result<bool> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if private_file(&metadata) => Ok(true),
        Ok(_) => Err(io::Error::other(
            "audit archive requires a private regular file (0600)",
        )),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(false),
        Err(error) => Err(error),
    }
}

fn rotate(target: &Path, archives: u8) -> io::Result<()> {
    let paths: Vec<_> = (1..=MAX_ARCHIVES)
        .map(|index| archive_path(target, index))
        .collect();
    let present = paths
        .iter()
        .map(|path| private_archive_exists(path))
        .collect::<io::Result<Vec<_>>>()?;
    let keep = usize::from(archives);
    for index in (keep..paths.len()).rev() {
        if present[index] {
            fs::remove_file(&paths[index])?;
        }
    }
    if keep == 0 {
        return fs::remove_file(target);
    }
    for index in (1..keep).rev() {
        if present[index - 1] {
            fs::rename(&paths[index - 1], &paths[index])?;
        }
    }
    fs::rename(target, &paths[0])
}

impl Audit {
    pub fn start(path: PathBuf, limit_kib: u64, archives: u8) -> io::Result<Self> {
        let file = open(&path, true)?;
        let mut size = file.metadata()?.len();
        let max_size = limit_kib * 1024;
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
                        if size + line.len() as u64 + 1 > max_size && file.is_some() {
                            rotate(&target, archives)?;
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
            limit_kib,
            archives,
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
            let mut buffer = Vec::new();
            file.take(32 * 1024).read_to_end(&mut buffer)?;
            let start = if offset == 0 {
                0
            } else {
                buffer
                    .iter()
                    .position(|&byte| byte == b'\n')
                    .map_or(buffer.len(), |index| index + 1)
            };
            Ok(buffer[start..]
                .split(|&byte| byte == b'\n')
                .rev()
                .filter_map(|line| serde_json::from_slice(line).ok())
                .take(100)
                .collect())
        })();
        serde_json::json!({
            "enabled": true,
            "dropped": self.dropped.load(Ordering::Relaxed),
            "errors": self.errors.load(Ordering::Relaxed),
            "file_limit_kib": self.limit_kib,
            "archives": self.archives,
            "read_error": read.is_err(),
            "entries": read.unwrap_or_default(),
        })
    }
}

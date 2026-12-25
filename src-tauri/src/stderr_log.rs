//! What WebKit, GTK, Mesa and GStreamer print to stderr, in the app log (Linux, detailed logging). Started from a desktop
//! icon the app has no terminal, so nobody would see it.
//!
//! WebKit's own processes inherit the descriptor, so their messages come too. Not captured: what GTK prints before `setup`.
//! After a panic the last lines may not reach the terminal; the panic itself is in the log.

use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd, OwnedFd, RawFd};
use std::sync::mpsc::sync_channel;
use std::sync::{LazyLock, OnceLock};
use std::time::{Duration, Instant};

use regex::Regex;

/// A line longer than this is read in pieces, so a program that never ends its line cannot fill the memory.
const MAX_READ: u64 = 16 * 1024;
const MAX_LINE_CHARS: usize = 2_000;
/// Room for what a start and an error print, while a constant flood stays under about 5 MB an hour: the log keeps 10 MB.
const MAX_LINES: u32 = 300;
const LINES_WINDOW: Duration = Duration::from_secs(60);

/// The real stderr while ours is redirected.
static SAVED: OnceLock<OwnedFd> = OnceLock::new();

static ANSI: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\x1b\[[0-9;]*[A-Za-z]").expect("valid regex"));

/// At most `max` lines in any `window`: a decoder that complains about every frame must not push the history out of the
/// log.
struct LineLimit {
    max: u32,
    window: Duration,
    start: Option<Instant>,
    taken: u32,
    dropped: u32,
}

impl LineLimit {
    fn new(max: u32, window: Duration) -> Self {
        Self { max, window, start: None, taken: 0, dropped: 0 }
    }

    /// `None` drops the line; `Some(n)` keeps it, after `n` dropped ones not reported yet.
    fn take(&mut self, now: Instant) -> Option<u32> {
        if self.start.is_none_or(|start| now.saturating_duration_since(start) >= self.window) {
            self.start = Some(now);
            self.taken = 0;
        }
        if self.taken >= self.max {
            self.dropped += 1;
            return None;
        }
        self.taken += 1;
        Some(std::mem::take(&mut self.dropped))
    }
}

/// A line for the log: no colours, no URL queries, not too long. `None` when nothing is left. The logger masks credentials.
fn clean_line(raw: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(raw);
    let text = ANSI.replace_all(&text, "");
    let text = crate::diagnostics::redact_urls(text.trim());
    (!text.is_empty()).then(|| text.chars().take(MAX_LINE_CHARS).collect())
}

fn check(result: libc::c_int) -> io::Result<libc::c_int> {
    if result < 0 {
        Err(io::Error::last_os_error())
    } else {
        Ok(result)
    }
}

/// Points `fd` at a new pipe. Returns what `fd` was and the pipe's read end. Child processes inherit `fd` and nothing else.
fn redirect(fd: RawFd) -> io::Result<(OwnedFd, File)> {
    let mut ends = [0; 2];
    // SAFETY: plain descriptor calls; each new descriptor gets exactly one owner.
    unsafe {
        let saved = OwnedFd::from_raw_fd(check(libc::fcntl(fd, libc::F_DUPFD_CLOEXEC, 3))?);
        check(libc::pipe2(ends.as_mut_ptr(), libc::O_CLOEXEC))?;
        let (read, write) = (File::from_raw_fd(ends[0]), OwnedFd::from_raw_fd(ends[1]));
        check(libc::dup2(write.as_raw_fd(), fd))?;
        Ok((saved, read))
    }
}

fn restore(saved: &OwnedFd, fd: RawFd) -> io::Result<()> {
    // SAFETY: `saved` is open; dup2 replaces `fd` in one step.
    check(unsafe { libc::dup2(saved.as_raw_fd(), fd) }).map(|_| ())
}

/// Copies the pipe to `emit` and to the real stderr until every writer is gone. It must not stop earlier: a full pipe
/// blocks its writers, WebKit included. So `emit` has its own thread: with a full disk the logger complains to stderr, and
/// this thread waiting for the logger would wait for itself. What `emit` is too slow for is dropped and counted.
fn forward(pipe: File, mut terminal: Option<File>, mut emit: impl FnMut(u32, &str) + Send + 'static) -> io::Result<()> {
    let (lines, queue) = sync_channel::<(u32, String)>(MAX_LINES as usize);
    std::thread::Builder::new().name("stderr-emit".into()).spawn(move || {
        for (dropped, line) in queue {
            emit(dropped, &line);
        }
    })?;
    let mut pipe = BufReader::new(pipe);
    let mut limit = LineLimit::new(MAX_LINES, LINES_WINDOW);
    let mut raw = Vec::new();
    loop {
        raw.clear();
        if pipe.by_ref().take(MAX_READ).read_until(b'\n', &mut raw)? == 0 {
            return Ok(());
        }
        if let Some(terminal) = terminal.as_mut() {
            let _ = terminal.write_all(&raw);
        }
        let Some(line) = clean_line(&raw) else { continue };
        let Some(dropped) = limit.take(Instant::now()) else { continue };
        if lines.try_send((dropped, line)).is_err() {
            limit.dropped += dropped + 1;
        }
    }
}

fn write_log(dropped: u32, line: &str) {
    if dropped > 0 {
        log::warn!(target: "stderr", "{dropped} stderr lines dropped (too many at once)");
    }
    log::info!(target: "stderr", "{line}");
}

/// Starts copying stderr into the log. Call before the first window, so WebKit's processes inherit it.
pub fn start() -> io::Result<()> {
    let (saved, pipe) = redirect(libc::STDERR_FILENO)?;
    let terminal = saved.try_clone().ok().map(File::from);
    let _ = SAVED.set(saved);
    let copy = move || {
        if let Err(e) = forward(pipe, terminal, write_log) {
            stop();
            log::warn!("stopped recording stderr: {e}");
        }
    };
    if let Err(e) = std::thread::Builder::new().name("stderr-log".into()).spawn(copy) {
        stop();
        return Err(e);
    }
    Ok(())
}

/// Gives stderr back. Call before a restart: the new process inherits it, and would otherwise write to a pipe nobody reads.
pub fn stop() {
    if let Some(Err(e)) = SAVED.get().map(|saved| restore(saved, libc::STDERR_FILENO)) {
        log::warn!("could not restore stderr: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Seek;

    #[test]
    fn cleans_a_line() {
        assert_eq!(clean_line(b"\x1b[33;01mWARN   \x1b[00m no file\n").as_deref(), Some("WARN    no file"));
        assert_eq!(clean_line(b"get https://a.b/c.m3u8?token=x\n").as_deref(), Some("get https://a.b/c.m3u8"));
        assert_eq!(clean_line(b"  \n"), None);
        assert_eq!(clean_line(&[b'a'; 5000]).unwrap().len(), 2000);
    }

    #[test]
    fn a_flood_is_cut_and_counted() {
        let t0 = Instant::now();
        let mut limit = LineLimit::new(2, Duration::from_secs(10));
        assert_eq!(limit.take(t0), Some(0));
        assert_eq!(limit.take(t0), Some(0));
        assert_eq!(limit.take(t0), None);
        assert_eq!(limit.take(t0), None);
        assert_eq!(limit.take(t0 + Duration::from_secs(10)), Some(2));
    }

    #[test]
    fn a_redirected_descriptor_comes_back() {
        // On a temporary file's descriptor, never on the test runner's own stderr.
        let mut file = tempfile::tempfile().unwrap();
        let (saved, mut pipe) = redirect(file.as_raw_fd()).unwrap();
        file.write_all(b"captured\n").unwrap();
        restore(&saved, file.as_raw_fd()).unwrap();
        file.write_all(b"direct\n").unwrap();
        let mut captured = String::new();
        pipe.read_to_string(&mut captured).unwrap();
        assert_eq!(captured, "captured\n");
        file.rewind().unwrap();
        let mut direct = String::new();
        file.read_to_string(&mut direct).unwrap();
        assert_eq!(direct, "direct\n");
    }

    /// With a full disk the logger prints its own error to stderr for every line, more than it was given.
    #[test]
    fn a_logger_that_complains_to_stderr_blocks_nobody() {
        let (pipe, writer) = io::pipe().unwrap();
        let mut complaints = writer.try_clone().unwrap();
        let mut program = writer;
        std::thread::spawn(move || {
            let _ = forward(File::from(OwnedFd::from(pipe)), None, move |_, _| {
                let _ = complaints.write_all("cannot write the log\n".repeat(1_000).as_bytes());
            });
        });
        let (done, finished) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            for _ in 0..1_000 {
                program.write_all(&[b'x'; 1_023]).unwrap();
                program.write_all(b"\n").unwrap();
            }
            let _ = done.send(());
        });
        assert!(finished.recv_timeout(Duration::from_secs(5)).is_ok(), "writing to stderr blocked");
    }
}

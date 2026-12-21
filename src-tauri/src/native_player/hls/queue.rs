//! Bytes between the async loader (writer) and mpv's demuxer thread (blocking reader).

use std::collections::VecDeque;
use std::sync::{Arc, Condvar, Mutex};

use bytes::Bytes;
use tokio::sync::Notify;

/// The queue was closed: the reader is gone or the loader was stopped.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Closed;

#[derive(Default)]
struct Inner {
    chunks: VecDeque<Bytes>,
    len: usize,
    cap: usize,
    closed: bool,
}

/// A byte FIFO with a soft cap: `push` waits while the queue holds `cap` bytes or more (one chunk
/// may overshoot it), `read_blocking` waits while it is empty.
pub struct ByteQueue {
    inner: Mutex<Inner>,
    readable: Condvar,
    writable: Notify,
}

impl ByteQueue {
    pub fn new(cap_bytes: usize) -> Arc<Self> {
        Arc::new(Self {
            inner: Mutex::new(Inner {
                cap: cap_bytes,
                ..Inner::default()
            }),
            readable: Condvar::new(),
            writable: Notify::new(),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        // A panic while holding the lock leaves plain data behind; keep serving it.
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Appends `chunk`, first waiting while the queue is at or over its cap.
    pub async fn push(&self, chunk: Bytes) -> Result<(), Closed> {
        loop {
            // Registered before the check, so a read between the check and the await still wakes us.
            let notified = self.writable.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            {
                let mut inner = self.lock();
                if inner.closed {
                    return Err(Closed);
                }
                if inner.len < inner.cap {
                    inner.len += chunk.len();
                    inner.chunks.push_back(chunk);
                    self.readable.notify_all();
                    return Ok(());
                }
            }
            notified.await;
        }
    }

    /// Copies queued bytes into `buf`, blocking the thread while the queue is empty. Returns 0
    /// only once the queue is closed and drained (or `buf` is empty).
    pub fn read_blocking(&self, buf: &mut [u8]) -> usize {
        if buf.is_empty() {
            return 0;
        }
        let mut inner = self.lock();
        while inner.chunks.is_empty() && !inner.closed {
            inner = self.readable.wait(inner).unwrap_or_else(|e| e.into_inner());
        }
        let mut n = 0;
        while n < buf.len() {
            let Some(front) = inner.chunks.front_mut() else {
                break;
            };
            let take = front.len().min(buf.len() - n);
            buf[n..n + take].copy_from_slice(&front.split_to(take));
            n += take;
            if front.is_empty() {
                inner.chunks.pop_front();
            }
        }
        inner.len -= n;
        drop(inner);
        if n > 0 {
            self.writable.notify_waiters();
        }
        n
    }

    /// Ends the stream: waiting and later pushes fail, the reader drains what is left, then gets 0.
    pub fn close(&self) {
        self.lock().closed = true;
        self.readable.notify_all();
        self.writable.notify_waiters();
    }

    /// Closes the queue and drops what it holds: the reader gets 0 at once (stop, not end).
    pub fn abort(&self) {
        {
            let mut inner = self.lock();
            inner.chunks.clear();
            inner.len = 0;
            inner.closed = true;
        }
        self.readable.notify_all();
        self.writable.notify_waiters();
    }

    /// Changes the cap (on a variant switch); a raise lets a waiting writer continue.
    pub fn set_cap(&self, cap_bytes: usize) {
        self.lock().cap = cap_bytes;
        self.writable.notify_waiters();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[tokio::test]
    async fn queue_blocks_reader_until_data_and_eofs_after_close() {
        let q = ByteQueue::new(1024);
        let reader = {
            let q = q.clone();
            std::thread::spawn(move || {
                let mut out = Vec::new();
                let mut buf = [0u8; 3];
                loop {
                    let n = q.read_blocking(&mut buf);
                    if n == 0 {
                        return out;
                    }
                    out.extend_from_slice(&buf[..n]);
                }
            })
        };
        std::thread::sleep(Duration::from_millis(50));
        assert!(!reader.is_finished(), "reader must block on an empty queue");
        q.push(Bytes::from_static(b"hello ")).await.unwrap();
        q.push(Bytes::from_static(b"world")).await.unwrap();
        q.close();
        assert_eq!(reader.join().unwrap(), b"hello world");
        assert_eq!(q.push(Bytes::from_static(b"x")).await, Err(Closed));
        assert_eq!(q.read_blocking(&mut [0u8; 4]), 0);

        // Abort drops what is queued: no draining.
        let q = ByteQueue::new(1024);
        q.push(Bytes::from_static(b"left over")).await.unwrap();
        q.abort();
        assert_eq!(q.read_blocking(&mut [0u8; 4]), 0);
    }

    #[tokio::test]
    async fn queue_push_waits_while_over_cap() {
        let q = ByteQueue::new(4);
        // One chunk may overshoot the cap; the next waits for the reader.
        q.push(Bytes::from_static(b"abcdef")).await.unwrap();
        let blocked =
            tokio::time::timeout(Duration::from_millis(50), q.push(Bytes::from_static(b"gh")))
                .await;
        assert!(blocked.is_err(), "push must wait while over cap");

        let reader = {
            let q = q.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(30));
                let mut buf = [0u8; 4];
                q.read_blocking(&mut buf);
                q.read_blocking(&mut buf)
            })
        };
        tokio::time::timeout(Duration::from_secs(2), q.push(Bytes::from_static(b"gh")))
            .await
            .expect("push resumes once the reader drains below cap")
            .unwrap();
        reader.join().unwrap();

        // Closing wakes a waiting writer with an error.
        let q = ByteQueue::new(1);
        q.push(Bytes::from_static(b"ab")).await.unwrap();
        let closer = q.clone();
        let waiter = tokio::spawn(async move {
            let q = q;
            q.push(Bytes::from_static(b"c")).await
        });
        tokio::time::sleep(Duration::from_millis(20)).await;
        closer.close();
        assert_eq!(waiter.await.unwrap(), Err(Closed));
    }
}

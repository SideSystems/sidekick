//! `sidekick-hls://<id>`: the custom mpv stream that reads the HLS loader's [`ByteQueue`] for session `<id>`.
//!
//! The loader's queue is registered under an id with [`open_session`] before `loadfile`; mpv's open callback takes it
//! out of the registry (an id opens once), and mpv's demuxer thread then reads it through `read_fn`. mpv's
//! `cancel_fn` (on stop/quit) aborts the queue so a blocked read returns at once; `close_fn` aborts it too, which
//! tells the loader the reader is gone.

// Consumed by the player controller, which the next task adds.
#![allow(dead_code)]

use std::collections::HashMap;
use std::ffi::{c_char, c_int, c_void, CStr};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use super::ffi::{self, mpv_stream_cb_info};
use super::hls::queue::ByteQueue;
use super::mpv::MpvSession;

/// The protocol name mpv matches (`sidekick-hls://…`).
pub const SCHEME: &str = "sidekick-hls";
const PREFIX: &str = "sidekick-hls://";

static SESSIONS: LazyLock<Mutex<HashMap<u64, Arc<ByteQueue>>>> = LazyLock::new(Default::default);

fn sessions() -> MutexGuard<'static, HashMap<u64, Arc<ByteQueue>>> {
    SESSIONS.lock().unwrap_or_else(|e| e.into_inner())
}

/// The URI mpv loads for session `id`.
pub fn uri(id: u64) -> String {
    format!("{PREFIX}{id}")
}

/// Makes `queue` openable as `sidekick-hls://<id>` (once). A queue already waiting under `id` is aborted.
pub fn open_session(id: u64, queue: Arc<ByteQueue>) {
    if let Some(old) = sessions().insert(id, queue) {
        old.abort();
    }
}

/// Withdraws a queue mpv never opened (e.g. the load failed), aborting it. No-op once mpv has opened it.
pub fn close_session(id: u64) {
    if let Some(queue) = sessions().remove(&id) {
        queue.abort();
    }
}

/// Registers the protocol on `session`'s core. Call once per session, after it is created and before `load`.
pub fn register(session: &MpvSession) -> Result<(), String> {
    let lib = ffi::libmpv().ok_or("libmpv is not available")?;
    let scheme = c"sidekick-hls";
    let rc = session
        .with_raw(|handle| {
            // SAFETY: a live handle (held under the session's read lock), a NUL-terminated static name and an
            // open callback that ignores user_data.
            unsafe {
                (lib.mpv_stream_cb_add_ro)(handle, scheme.as_ptr(), std::ptr::null_mut(), open_fn)
            }
        })
        .ok_or("mpv session is shut down")?;
    if rc < 0 {
        return Err(format!("mpv_stream_cb_add_ro: error {rc}"));
    }
    Ok(())
}

fn parse_id(uri: &str) -> Option<u64> {
    uri.strip_prefix(PREFIX)?.trim_end_matches('/').parse().ok()
}

/// The cookie mpv hands back to the stream callbacks: a leaked `Box<Arc<ByteQueue>>`, freed in `close_fn`.
///
/// # Safety
/// `cookie` must come from `open_fn` and not have been closed.
unsafe fn queue<'a>(cookie: *mut c_void) -> &'a ByteQueue {
    &*(cookie as *const Arc<ByteQueue>)
}

unsafe extern "C" fn open_fn(
    _user_data: *mut c_void,
    uri: *mut c_char,
    info: *mut mpv_stream_cb_info,
) -> c_int {
    catch_unwind(AssertUnwindSafe(|| {
        if uri.is_null() || info.is_null() {
            return ffi::MPV_ERROR_LOADING_FAILED;
        }
        // SAFETY: mpv passes a NUL-terminated URI.
        let uri = unsafe { CStr::from_ptr(uri) }.to_string_lossy();
        let Some(id) = parse_id(&uri) else {
            log::warn!("sidekick-hls: not a session URI");
            return ffi::MPV_ERROR_LOADING_FAILED;
        };
        let Some(queue) = sessions().remove(&id) else {
            log::warn!("sidekick-hls: no stream waiting for session {id}");
            return ffi::MPV_ERROR_LOADING_FAILED;
        };
        // SAFETY: mpv passes a writable info struct, valid for this call.
        let info = unsafe { &mut *info };
        info.cookie = Box::into_raw(Box::new(queue)) as *mut c_void;
        info.read_fn = Some(read_fn);
        info.seek_fn = None; // a live byte stream: not seekable
        info.size_fn = None; // size unknown
        info.close_fn = Some(close_fn);
        info.cancel_fn = Some(cancel_fn);
        log::info!("sidekick-hls: opened session {id}");
        0
    }))
    .unwrap_or(ffi::MPV_ERROR_LOADING_FAILED)
}

unsafe extern "C" fn read_fn(cookie: *mut c_void, buf: *mut c_char, nbytes: u64) -> i64 {
    catch_unwind(AssertUnwindSafe(|| {
        if buf.is_null() {
            return -1;
        }
        let len = usize::try_from(nbytes)
            .unwrap_or(usize::MAX)
            .min(isize::MAX as usize);
        // SAFETY: mpv gives a writable buffer of `nbytes` bytes; the cookie is live until close_fn.
        let buf = unsafe { std::slice::from_raw_parts_mut(buf as *mut u8, len) };
        unsafe { queue(cookie) }.read_blocking(buf) as i64
    }))
    .unwrap_or(-1)
}

unsafe extern "C" fn cancel_fn(cookie: *mut c_void) {
    // SAFETY: the cookie is live until close_fn; abort only takes the queue's lock and never blocks on a reader.
    let _ = catch_unwind(AssertUnwindSafe(|| unsafe { queue(cookie) }.abort()));
}

unsafe extern "C" fn close_fn(cookie: *mut c_void) {
    let _ = catch_unwind(AssertUnwindSafe(|| {
        // SAFETY: the cookie came from Box::into_raw in open_fn and mpv calls close_fn once, last.
        let queue = unsafe { Box::from_raw(cookie as *mut Arc<ByteQueue>) };
        queue.abort();
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::browser::VideoDecode;
    use crate::native_player::file_source::{file_properties, live_properties};
    use crate::native_player::mpv::{mpv_options, MpvState};
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    #[test]
    #[ignore = "needs a system libmpv and /usr/bin/ffmpeg"]
    fn plays_a_generated_ts_through_the_custom_protocol() {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir =
            std::env::temp_dir().join(format!("sidekick-mpv-test-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let ts = dir.join("test.ts");
        let status = std::process::Command::new("ffmpeg")
            .args([
                "-v",
                "error",
                "-y",
                "-f",
                "lavfi",
                "-i",
                "testsrc=duration=3:size=320x240:rate=25",
            ])
            .args([
                "-f",
                "lavfi",
                "-i",
                "sine=duration=3",
                "-c:v",
                "mpeg2video",
                "-c:a",
                "mp2",
            ])
            // Timestamps from 0: mpv keeps them as they are (rebase-start-time=no), and ffmpeg's default mux delay
            // would start time-pos at ~1.4 s.
            .args(["-muxdelay", "0", "-muxpreload", "0", "-f", "mpegts"])
            .arg(&ts)
            .status()
            .expect("ffmpeg runs");
        assert!(status.success(), "ffmpeg failed");
        let data = std::fs::read(&ts).unwrap();
        std::fs::remove_dir_all(&dir).ok();

        // The real option set, minus outputs: there is no render context or sound card in a test.
        let mut options = mpv_options(VideoDecode::Software);
        options.retain(|(k, _)| *k != "vo");
        options.push(("vo", "null"));
        options.push(("ao", "null"));
        let session = MpvSession::with_options(&options).expect("mpv session");
        register(&session).expect("protocol registered");
        // A core that played a recording before.
        for (name, value) in file_properties(20.0, None).into_iter().chain(live_properties()) {
            session.set(name, &value).unwrap();
        }

        let queue = ByteQueue::new(1 << 20);
        open_session(1, queue.clone());
        let feeder = std::thread::spawn(move || {
            let rt = tokio::runtime::Builder::new_current_thread()
                .build()
                .unwrap();
            rt.block_on(async {
                for chunk in data.chunks(64 * 1024) {
                    if queue
                        .push(bytes::Bytes::copy_from_slice(chunk))
                        .await
                        .is_err()
                    {
                        return;
                    }
                }
                queue.close();
            });
        });

        let (tx, rx) = mpsc::channel::<MpvState>();
        session.on_state(Box::new(move |state| {
            let _ = tx.send(state.clone());
        }));
        session.load("sidekick-hls://1", 1).expect("loadfile");

        let loaded = Instant::now();
        let deadline = loaded + Duration::from_secs(10);
        let mut last = None;
        loop {
            let left = deadline.saturating_duration_since(Instant::now());
            match rx.recv_timeout(left) {
                Ok(state) => {
                    if state.time_pos.is_some_and(|t| t > 1.0) {
                        break;
                    }
                    last = Some(state);
                }
                Err(_) => panic!("time-pos never passed 1 s; last state: {last:?}"),
            }
        }
        // The stream starts at 0 (see the ffmpeg args), so this is a second of real-time playback, not a raw PTS.
        assert!(
            loaded.elapsed() > Duration::from_millis(800),
            "played faster than real time: {:?}",
            loaded.elapsed()
        );
        drop(session);
        feeder.join().unwrap();
    }

    #[tokio::test]
    async fn open_callback_takes_the_queue_once_and_rejects_unknown_ids() {
        let mut info = std::mem::MaybeUninit::<mpv_stream_cb_info>::zeroed();
        let unknown = std::ffi::CString::new("sidekick-hls://424242").unwrap();
        let rc = unsafe {
            open_fn(
                std::ptr::null_mut(),
                unknown.as_ptr() as *mut c_char,
                info.as_mut_ptr(),
            )
        };
        assert_eq!(rc, ffi::MPV_ERROR_LOADING_FAILED);
        let garbage = std::ffi::CString::new("sidekick-hls://nope").unwrap();
        let rc = unsafe {
            open_fn(
                std::ptr::null_mut(),
                garbage.as_ptr() as *mut c_char,
                info.as_mut_ptr(),
            )
        };
        assert_eq!(rc, ffi::MPV_ERROR_LOADING_FAILED);

        let queue = ByteQueue::new(1024);
        queue
            .push(bytes::Bytes::from_static(b"abcdef"))
            .await
            .unwrap();
        open_session(424243, queue.clone());
        let known = std::ffi::CString::new("sidekick-hls://424243").unwrap();
        let rc = unsafe {
            open_fn(
                std::ptr::null_mut(),
                known.as_ptr() as *mut c_char,
                info.as_mut_ptr(),
            )
        };
        assert_eq!(rc, 0);
        let info = unsafe { info.assume_init() };
        assert!(info.seek_fn.is_none() && info.size_fn.is_none());
        assert_eq!(Arc::strong_count(&queue), 2, "the cookie holds the queue");

        // An id opens once.
        let mut again = std::mem::MaybeUninit::<mpv_stream_cb_info>::zeroed();
        let rc = unsafe {
            open_fn(
                std::ptr::null_mut(),
                known.as_ptr() as *mut c_char,
                again.as_mut_ptr(),
            )
        };
        assert_eq!(rc, ffi::MPV_ERROR_LOADING_FAILED);

        let mut buf = [0u8; 4];
        let n = unsafe { (info.read_fn.unwrap())(info.cookie, buf.as_mut_ptr() as *mut c_char, 4) };
        assert_eq!((n, &buf), (4, b"abcd"));
        // Cancel aborts: the next read is EOF at once, without draining.
        unsafe { (info.cancel_fn.unwrap())(info.cookie) };
        let n = unsafe { (info.read_fn.unwrap())(info.cookie, buf.as_mut_ptr() as *mut c_char, 4) };
        assert_eq!(n, 0);
        unsafe { (info.close_fn.unwrap())(info.cookie) };
        assert_eq!(Arc::strong_count(&queue), 1, "close frees the cookie");
    }

    #[test]
    fn parses_session_ids() {
        assert_eq!(parse_id("sidekick-hls://17"), Some(17));
        assert_eq!(parse_id("sidekick-hls://17/"), Some(17));
        assert_eq!(parse_id(&uri(9)), Some(9));
        assert_eq!(parse_id("https://17"), None);
        assert_eq!(parse_id("sidekick-hls://"), None);
    }

    #[test]
    #[ignore = "needs a system libmpv"]
    fn shutdown_interrupts_a_blocked_read() {
        let mut options = mpv_options(VideoDecode::Software);
        options.retain(|(k, _)| *k != "vo");
        options.push(("vo", "null"));
        options.push(("ao", "null"));
        let session = MpvSession::with_options(&options).expect("mpv session");
        register(&session).expect("protocol registered");
        // Never written to or closed: mpv's demuxer blocks in read_fn until cancel_fn aborts the queue.
        let queue = ByteQueue::new(1024);
        open_session(2, queue.clone());
        session.load(&uri(2), 2).expect("loadfile");
        let deadline = Instant::now() + Duration::from_secs(5);
        while Arc::strong_count(&queue) == 1 {
            assert!(Instant::now() < deadline, "mpv never opened the stream");
            std::thread::sleep(Duration::from_millis(10));
        }
        // Let the demuxer get into its first (blocking) read. mpv 0.42 leaks the stream, calling neither cancel_fn
        // nor close_fn, when the core is destroyed between open_fn and that first read; LoaderHandle::stop aborts
        // the queue on that path anyway.
        std::thread::sleep(Duration::from_millis(300));
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            drop(session);
            let _ = tx.send(());
        });
        rx.recv_timeout(Duration::from_secs(5))
            .expect("shutdown returned while a read was blocked");
        assert_eq!(Arc::strong_count(&queue), 1, "mpv closed the stream");
        assert_eq!(
            queue.read_blocking(&mut [0u8; 1]),
            0,
            "the queue was aborted"
        );
    }
}

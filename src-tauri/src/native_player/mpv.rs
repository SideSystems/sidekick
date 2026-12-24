//! One libmpv player core: options, observed properties delivered as [`MpvState`] snapshots, mpv's log routed
//! through `log` with URLs and tokens masked, and an orderly shutdown.
//!
//! Threading: mpv's client API is thread-safe, so commands and properties are used from any thread. Only
//! `mpv_wait_event` is single-reader; one event thread per session owns it. Shutdown (see [`MpvSession::shutdown`])
//! stops that thread first (flag + `mpv_wakeup`, then join) and only then calls `mpv_terminate_destroy` from the
//! shutting-down thread, so no call ever overlaps the destroy on the same handle (client.h: "it's not safe to call
//! other functions concurrently on the same context").

// Consumed by the player controller, which the next task adds.
#![allow(dead_code)]

use std::ffi::{c_char, c_int, c_void, CStr, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, RwLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use serde::Serialize;

use super::ffi::{self, libmpv, mpv_event_end_file, mpv_event_log_message, mpv_event_property, mpv_event_start_file, mpv_handle, Libmpv};
use crate::browser::VideoDecode;

/// The options every session starts with, set before `mpv_initialize`.
pub fn mpv_options(decode: VideoDecode) -> Vec<(&'static str, &'static str)> {
    let hwdec = match decode {
        VideoDecode::Hardware => "auto-safe",
        VideoDecode::Software => "no",
    };
    vec![
        ("vo", "libmpv"),
        ("hwdec", hwdec),
        ("terminal", "no"),
        ("keep-open", "yes"),
        ("rebase-start-time", "no"),
        ("cache", "yes"),
        ("demuxer-readahead-secs", "30"),
        ("demuxer-max-bytes", "64MiB"),
        ("audio-pitch-correction", "yes"),
        ("idle", "yes"),
    ]
}

/// The observed properties, as of the last change mpv reported. `None` until mpv has a value (or while it has none,
/// e.g. `time-pos` with nothing loaded).
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MpvState {
    pub paused: Option<bool>,
    pub paused_for_cache: Option<bool>,
    pub time_pos: Option<f64>,
    pub demuxer_cache_duration: Option<f64>,
    pub speed: Option<f64>,
    pub volume: Option<f64>,
    pub mute: Option<bool>,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub estimated_vf_fps: Option<f64>,
    pub frame_drop_count: Option<i64>,
    pub idle_active: Option<bool>,
    pub eof_reached: Option<bool>,
    pub duration: Option<f64>,
    pub seeking: Option<bool>,
}

/// Receives the full state after every observed change, on the session's event thread. Keep it quick: mpv's event
/// queue is drained by that thread.
pub type StateCallback = Box<dyn Fn(&MpvState) + Send>;

/// Receives the session a file was loaded for (see [`MpvSession::load`]), on the event thread like [`StateCallback`].
pub type FileCallback = Box<dyn Fn(u64) + Send>;

/// The observed properties, their typed formats and where they land; the index is the observation's reply id.
const OBSERVED: [(&CStr, c_int); 15] = [
    (c"pause", ffi::MPV_FORMAT_FLAG),
    (c"paused-for-cache", ffi::MPV_FORMAT_FLAG),
    (c"time-pos", ffi::MPV_FORMAT_DOUBLE),
    (c"demuxer-cache-duration", ffi::MPV_FORMAT_DOUBLE),
    (c"speed", ffi::MPV_FORMAT_DOUBLE),
    (c"volume", ffi::MPV_FORMAT_DOUBLE),
    (c"mute", ffi::MPV_FORMAT_FLAG),
    (c"width", ffi::MPV_FORMAT_INT64),
    (c"height", ffi::MPV_FORMAT_INT64),
    (c"estimated-vf-fps", ffi::MPV_FORMAT_DOUBLE),
    (c"frame-drop-count", ffi::MPV_FORMAT_INT64),
    (c"idle-active", ffi::MPV_FORMAT_FLAG),
    (c"eof-reached", ffi::MPV_FORMAT_FLAG),
    (c"duration", ffi::MPV_FORMAT_DOUBLE),
    (c"seeking", ffi::MPV_FORMAT_FLAG),
];

/// Writes one property-change event into `state`. A format other than the requested one (mpv sends
/// `MPV_FORMAT_NONE` when the property has no value) clears the field.
///
/// # Safety
/// `prop.data` must point to a value of `prop.format`, as mpv guarantees for a property-change event.
unsafe fn apply_change(state: &mut MpvState, index: u64, prop: &mpv_event_property) {
    let flag = || {
        (prop.format == ffi::MPV_FORMAT_FLAG && !prop.data.is_null())
            .then(|| *(prop.data as *const c_int) != 0)
    };
    let double = || {
        (prop.format == ffi::MPV_FORMAT_DOUBLE && !prop.data.is_null())
            .then(|| *(prop.data as *const f64))
    };
    let int = || {
        (prop.format == ffi::MPV_FORMAT_INT64 && !prop.data.is_null())
            .then(|| *(prop.data as *const i64))
    };
    match index {
        0 => state.paused = flag(),
        1 => state.paused_for_cache = flag(),
        2 => state.time_pos = double(),
        3 => state.demuxer_cache_duration = double(),
        4 => state.speed = double(),
        5 => state.volume = double(),
        6 => state.mute = flag(),
        7 => state.width = int(),
        8 => state.height = int(),
        9 => state.estimated_vf_fps = double(),
        10 => state.frame_drop_count = int(),
        11 => state.idle_active = flag(),
        12 => state.eof_reached = flag(),
        13 => state.duration = double(),
        14 => state.seeking = flag(),
        _ => {}
    }
}

/// Reads every observed property as it is now. A file change can reach the event thread before the changes it brings,
/// and `state` would still be the last file's.
///
/// # Safety
/// `handle` must be alive.
unsafe fn read_all(lib: &Libmpv, handle: *mut mpv_handle, state: &mut MpvState) {
    for (index, (name, format)) in OBSERVED.iter().enumerate() {
        // As large as any of the formats, and aligned for them.
        let mut value = 0u64;
        let data = &mut value as *mut u64 as *mut c_void;
        let rc = (lib.mpv_get_property)(handle, name.as_ptr(), *format, data);
        let format = if rc < 0 { ffi::MPV_FORMAT_NONE } else { *format };
        apply_change(state, index as u64, &mpv_event_property { name: name.as_ptr(), format, data });
    }
}

/// An mpv log line made safe to keep: query strings and fragments of http(s) and `sidekick-hls` URLs dropped
/// (scheme, host and path stay, which is what diagnosing needs; Kick's tokens live in the query), then the
/// app's usual credential masking.
pub fn redact_mpv_line(line: &str) -> String {
    crate::diagnostics::redact(&crate::diagnostics::redact_urls(line))
}

/// How much mpv tells us. "info" rather than "warn": the hwdec choice and the stream/demuxer opening are logged at info,
/// and those are what a playback report needs. "v" adds the GPU, the driver and the decoder's reasons; it is not per frame
/// (278 lines for 10 s of 60 fps video), which "debug" would be.
fn mpv_log_request(detailed: bool) -> &'static CStr {
    if detailed {
        c"v"
    } else {
        c"info"
    }
}

fn log_level(level: &str) -> log::Level {
    match level {
        "fatal" | "error" => log::Level::Error,
        "warn" => log::Level::Warn,
        "info" => log::Level::Info,
        "trace" => log::Level::Trace,
        _ => log::Level::Debug, // "v", "debug"
    }
}

/// # Safety
/// `msg` must be the data of a `MPV_EVENT_LOG_MESSAGE` event that is still current.
unsafe fn log_message(msg: &mpv_event_log_message) {
    let text = |p: *const c_char| {
        if p.is_null() {
            "".into()
        } else {
            CStr::from_ptr(p).to_string_lossy()
        }
    };
    let line = text(msg.text);
    let line = line.trim_end();
    if line.is_empty() {
        return;
    }
    log::log!(
        log_level(&text(msg.level)),
        "mpv[{}] {}",
        text(msg.prefix),
        redact_mpv_line(line)
    );
}

fn error_string(lib: &Libmpv, code: c_int) -> String {
    // SAFETY: mpv_error_string returns a static string for any code.
    let s = unsafe { (lib.mpv_error_string)(code) };
    if s.is_null() {
        return format!("error {code}");
    }
    // SAFETY: non-null, NUL-terminated and static.
    unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned()
}

/// The raw handle. SAFETY: mpv's client API is thread-safe for everything except `mpv_wait_event` (only the event
/// thread calls it) and `mpv_terminate_destroy` (called by `shutdown` once the event thread is joined, under the
/// write lock that keeps every other call out).
#[derive(Clone, Copy)]
struct Handle(*mut mpv_handle);
unsafe impl Send for Handle {}
unsafe impl Sync for Handle {}

/// The file of the last [`MpvSession::load`].
#[derive(Default)]
struct Loaded {
    /// mpv's playlist entry ID; 0 before the first file.
    entry: i64,
    session: u64,
}

struct Shared {
    state: Mutex<MpvState>,
    callback: Mutex<Option<StateCallback>>,
    /// Held during a whole `load`, so that the event thread never sees a file of which it can't tell the session.
    loaded: Mutex<Loaded>,
    on_loaded: Mutex<Option<FileCallback>>,
    on_failed: Mutex<Option<FileCallback>>,
}

impl Shared {
    /// Calls `callback` when playlist entry `entry` is still the file loaded last.
    fn tell(&self, callback: &Mutex<Option<FileCallback>>, entry: i64) {
        let session = {
            let loaded = lock(&self.loaded);
            if entry == 0 || loaded.entry != entry {
                return;
            }
            loaded.session
        };
        if let Some(callback) = lock(callback).as_ref() {
            if catch_unwind(AssertUnwindSafe(|| callback(session))).is_err() {
                log::error!("mpv: file callback panicked");
            }
        }
    }
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// One mpv core and its event thread.
///
/// Shutdown contract: a render context created (and later freed) inside [`MpvSession::with_raw`] must be freed with
/// `mpv_render_context_free` *before* [`MpvSession::shutdown`] runs (render.h: freeing it after the core is
/// destroyed is undefined behaviour). Call `shutdown` explicitly after freeing it; `Drop` calls it too when it was
/// not called, which is only safe when no render context exists.
pub struct MpvSession {
    lib: &'static Libmpv,
    /// Null once shut down; every call takes the read lock, the destroy takes the write lock.
    handle: RwLock<Handle>,
    stop: Arc<AtomicBool>,
    shared: Arc<Shared>,
    thread: Mutex<Option<JoinHandle<()>>>,
}

impl MpvSession {
    /// A session with [`mpv_options`] for `decode`.
    pub fn new(decode: VideoDecode) -> Result<Self, String> {
        Self::with_options(&mpv_options(decode))
    }

    /// A session with exactly `options` (tests swap the outputs for `null`).
    pub fn with_options(options: &[(&str, &str)]) -> Result<Self, String> {
        let lib = libmpv().ok_or("libmpv is not available")?;
        // SAFETY: plain constructor; libmpv() already set LC_NUMERIC=C.
        let raw = unsafe { (lib.mpv_create)() };
        if raw.is_null() {
            return Err("mpv_create failed".into());
        }
        let fail = |msg: String| {
            // SAFETY: the handle is ours, no other thread has it yet.
            unsafe { (lib.mpv_terminate_destroy)(raw) };
            Err(msg)
        };
        for (name, value) in options {
            let (Ok(cname), Ok(cvalue)) = (CString::new(*name), CString::new(*value)) else {
                return fail(format!("mpv option {name} contains NUL"));
            };
            // SAFETY: valid handle and NUL-terminated strings.
            let rc = unsafe { (lib.mpv_set_option_string)(raw, cname.as_ptr(), cvalue.as_ptr()) };
            if rc < 0 {
                return fail(format!(
                    "mpv option {name}={value}: {}",
                    error_string(lib, rc)
                ));
            }
        }
        // SAFETY: valid handle, NUL-terminated literal.
        unsafe { (lib.mpv_request_log_messages)(raw, mpv_log_request(crate::detailed_log::on()).as_ptr()) };
        // SAFETY: valid handle.
        let rc = unsafe { (lib.mpv_initialize)(raw) };
        if rc < 0 {
            return fail(format!("mpv_initialize: {}", error_string(lib, rc)));
        }
        for (index, (name, format)) in OBSERVED.iter().enumerate() {
            // SAFETY: valid handle, NUL-terminated static name.
            let rc =
                unsafe { (lib.mpv_observe_property)(raw, index as u64, name.as_ptr(), *format) };
            if rc < 0 {
                return fail(format!("mpv observe {name:?}: {}", error_string(lib, rc)));
            }
        }

        let handle = Handle(raw);
        let stop = Arc::new(AtomicBool::new(false));
        let shared = Arc::new(Shared {
            state: Mutex::new(MpvState::default()),
            callback: Mutex::new(None),
            loaded: Mutex::default(),
            on_loaded: Mutex::new(None),
            on_failed: Mutex::new(None),
        });
        let thread = {
            let (stop, shared) = (stop.clone(), shared.clone());
            std::thread::Builder::new()
                .name("mpv-events".into())
                .spawn(move || event_loop(lib, handle, &stop, &shared))
        };
        let thread = match thread {
            Ok(thread) => thread,
            Err(e) => return fail(format!("mpv event thread: {e}")),
        };
        Ok(Self {
            lib,
            handle: RwLock::new(handle),
            stop,
            shared,
            thread: Mutex::new(Some(thread)),
        })
    }

    /// Sets the state callback and calls it once with the current state.
    pub fn on_state(&self, callback: StateCallback) {
        let snapshot = lock(&self.shared.state).clone();
        let mut slot = lock(&self.shared.callback);
        callback(&snapshot);
        *slot = Some(callback);
    }

    /// `callback` runs when mpv has opened the file loaded last: from here on it reports that one's state.
    pub fn on_loaded(&self, callback: FileCallback) {
        *lock(&self.shared.on_loaded) = Some(callback);
    }

    /// `callback` runs when the file loaded last could not be opened or played. Its end, a stop and another load are
    /// no failures.
    pub fn on_failed(&self, callback: FileCallback) {
        *lock(&self.shared.on_failed) = Some(callback);
    }

    /// The current state, without waiting for a change.
    pub fn state(&self) -> MpvState {
        lock(&self.shared.state).clone()
    }

    fn with_handle<T>(
        &self,
        f: impl FnOnce(*mut mpv_handle) -> Result<T, String>,
    ) -> Result<T, String> {
        let handle = self.handle.read().unwrap_or_else(|e| e.into_inner());
        if handle.0.is_null() {
            return Err("mpv session is shut down".into());
        }
        f(handle.0)
    }

    /// Runs an mpv command (synchronously, as `mpv_command` does).
    pub fn command(&self, args: &[&str]) -> Result<(), String> {
        let args: Vec<CString> = args
            .iter()
            .map(|a| CString::new(*a))
            .collect::<Result<_, _>>()
            .map_err(|_| "mpv command contains NUL")?;
        let mut ptrs: Vec<*const c_char> = args.iter().map(|a| a.as_ptr()).collect();
        ptrs.push(std::ptr::null());
        let name = args
            .first()
            .map(|a| a.to_string_lossy().into_owned())
            .unwrap_or_default();
        self.with_handle(|h| {
            // SAFETY: valid handle; NULL-terminated array of NUL-terminated strings that outlive the call.
            let rc = unsafe { (self.lib.mpv_command)(h, ptrs.as_ptr()) };
            if rc < 0 {
                Err(format!("mpv {name}: {}", error_string(self.lib, rc)))
            } else {
                Ok(())
            }
        })
    }

    /// Replaces what is playing with `uri` (`loadfile <uri> replace`). `session` is what [`Self::on_loaded`] and
    /// [`Self::on_failed`] get for it; they are not called for a file that another one has replaced.
    pub fn load(&self, uri: &str, session: u64) -> Result<(), String> {
        // The event thread waits for this lock, but mpv never waits for the event thread.
        let mut loaded = lock(&self.shared.loaded);
        self.command(&["loadfile", uri])?;
        let entry = self
            .get("playlist/0/id")
            .and_then(|id| id.parse().ok())
            .ok_or("mpv did not take the file")?;
        *loaded = Loaded { entry, session };
        Ok(())
    }

    /// Sets a property from its string form.
    pub fn set(&self, name: &str, value: &str) -> Result<(), String> {
        let (cname, cvalue) = (
            CString::new(name).map_err(|_| "property name contains NUL")?,
            CString::new(value).map_err(|_| "property value contains NUL")?,
        );
        self.with_handle(|h| {
            // SAFETY: valid handle and NUL-terminated strings.
            let rc =
                unsafe { (self.lib.mpv_set_property_string)(h, cname.as_ptr(), cvalue.as_ptr()) };
            if rc < 0 {
                Err(format!("mpv set {name}: {}", error_string(self.lib, rc)))
            } else {
                Ok(())
            }
        })
    }

    /// A property's string form, `None` when it is unavailable or the session is shut down.
    pub fn get(&self, name: &str) -> Option<String> {
        let cname = CString::new(name).ok()?;
        self.with_handle(|h| {
            // SAFETY: valid handle and NUL-terminated name.
            let value = unsafe { (self.lib.mpv_get_property_string)(h, cname.as_ptr()) };
            if value.is_null() {
                return Err(String::new());
            }
            // SAFETY: mpv returned a NUL-terminated string that we own until mpv_free.
            let text = unsafe { CStr::from_ptr(value) }
                .to_string_lossy()
                .into_owned();
            // SAFETY: allocated by mpv, freed once.
            unsafe { (self.lib.mpv_free)(value as *mut c_void) };
            Ok(text)
        })
        .ok()
    }

    /// The handle, null after [`MpvSession::shutdown`]. Nothing stops a concurrent shutdown from destroying it
    /// right after this returns: use [`MpvSession::with_raw`] for anything that calls mpv with it (the render
    /// context's create and free included).
    pub fn raw(&self) -> *mut mpv_handle {
        self.handle.read().unwrap_or_else(|e| e.into_inner()).0
    }

    /// Runs `f` with the live handle under the read lock, so the core can't be destroyed meanwhile; `None` once
    /// shut down. Task 8 must create and free the render context through this.
    pub(crate) fn with_raw<R>(&self, f: impl FnOnce(*mut mpv_handle) -> R) -> Option<R> {
        let handle = self.handle.read().unwrap_or_else(|e| e.into_inner());
        (!handle.0.is_null()).then(|| f(handle.0))
    }

    /// Stops the event thread and destroys the core (blocking until mpv has quit; open streams are cancelled, which
    /// aborts their queues). Idempotent. Free any render context first: see the type's docs.
    ///
    /// Safe to call on the event thread itself (e.g. the last `Arc<MpvSession>` dropped inside the state
    /// callback): that thread is between two `mpv_wait_event` calls, so it destroys the core directly instead of
    /// joining itself, and the loop sees the stop flag before it would touch the handle again.
    pub fn shutdown(&self) {
        let Some(thread) = lock(&self.thread).take() else {
            return;
        };
        self.stop.store(true, Ordering::SeqCst);
        if thread.thread().id() != std::thread::current().id() {
            // A wakeup with nobody waiting makes the next wait return at once, so the flag can't be missed.
            let _ = self.with_raw(|h| {
                // SAFETY: the handle is alive under the read lock; mpv_wakeup is thread-safe.
                unsafe { (self.lib.mpv_wakeup)(h) };
            });
            if thread.join().is_err() {
                log::error!("mpv: event thread panicked");
            }
        }
        // On the event thread, `thread` is dropped here, which detaches it; it exits once the callback returns.
        let mut handle = self.handle.write().unwrap_or_else(|e| e.into_inner());
        if !handle.0.is_null() {
            // SAFETY: the event thread is joined, or is this thread and won't call mpv again (stop is set); the
            // write lock keeps every other call out.
            unsafe { (self.lib.mpv_terminate_destroy)(handle.0) };
            handle.0 = std::ptr::null_mut();
        }
    }
}

impl Drop for MpvSession {
    fn drop(&mut self) {
        self.shutdown();
    }
}

/// How often a playing session logs its numbers (detailed logging).
const STATS_EVERY: Duration = Duration::from_secs(5);

/// How playback goes. `dropped_before` is mpv's drop count at the last line; mpv starts it again with each file.
fn stats_line(id: u32, state: &MpvState, dropped_before: i64) -> String {
    let number = |n: Option<f64>| n.map_or("?".into(), |n| format!("{n:.1}"));
    format!(
        "mpv#{id}: {} fps, {} frames dropped, {} s buffered",
        number(state.estimated_vf_fps),
        (state.frame_drop_count.unwrap_or(0) - dropped_before).max(0),
        number(state.demuxer_cache_duration)
    )
}

fn event_loop(lib: &'static Libmpv, handle: Handle, stop: &AtomicBool, shared: &Shared) {
    // The playlist entry mpv is at; `MPV_EVENT_FILE_LOADED` doesn't name it.
    let mut entry = 0;
    // Tells the players of a multistream apart in the log.
    static NEXT_ID: AtomicU32 = AtomicU32::new(1);
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let mut stats_at = Instant::now();
    let mut dropped_before = 0;
    while !stop.load(Ordering::SeqCst) {
        // SAFETY: this thread is the handle's only event reader, and shutdown destroys it only after joining us
        // or, when it runs on this thread, after setting `stop`, which this check reads before every wait.
        // The event stays valid until the next mpv_wait_event call.
        let event = unsafe { &*(lib.mpv_wait_event)(handle.0, -1.0) };
        match event.event_id {
            ffi::MPV_EVENT_SHUTDOWN => break,
            ffi::MPV_EVENT_LOG_MESSAGE if !event.data.is_null() => {
                // SAFETY: a log-message event carries an mpv_event_log_message.
                unsafe { log_message(&*(event.data as *const mpv_event_log_message)) };
            }
            ffi::MPV_EVENT_PROPERTY_CHANGE if !event.data.is_null() => {
                let snapshot = {
                    let mut state = lock(&shared.state);
                    // SAFETY: a property-change event carries an mpv_event_property whose data matches its format.
                    unsafe {
                        apply_change(
                            &mut state,
                            event.reply_userdata,
                            &*(event.data as *const mpv_event_property),
                        )
                    };
                    state.clone()
                };
                let playing = snapshot.paused == Some(false) && snapshot.idle_active == Some(false);
                // `time-pos` changes all the time during playback, so this needs no timer.
                if playing && crate::detailed_log::on() && stats_at.elapsed() >= STATS_EVERY {
                    log::debug!("{}", stats_line(id, &snapshot, dropped_before));
                    stats_at = Instant::now();
                    dropped_before = snapshot.frame_drop_count.unwrap_or(0);
                }
                if let Some(callback) = lock(&shared.callback).as_ref() {
                    // A panicking callback must not stop the thread that drains mpv's event queue.
                    if catch_unwind(AssertUnwindSafe(|| callback(&snapshot))).is_err() {
                        log::error!("mpv: state callback panicked");
                    }
                }
            }
            ffi::MPV_EVENT_START_FILE if !event.data.is_null() => {
                // SAFETY: a start-file event carries an mpv_event_start_file.
                entry = unsafe { &*(event.data as *const mpv_event_start_file) }.playlist_entry_id;
            }
            ffi::MPV_EVENT_FILE_LOADED => {
                let mut state = lock(&shared.state).clone();
                // SAFETY: the handle is alive, as for mpv_wait_event above.
                unsafe { read_all(lib, handle.0, &mut state) };
                *lock(&shared.state) = state;
                shared.tell(&shared.on_loaded, entry);
            }
            ffi::MPV_EVENT_END_FILE if !event.data.is_null() => {
                // SAFETY: an end-file event carries an mpv_event_end_file.
                let end = unsafe { &*(event.data as *const mpv_event_end_file) };
                let failure = match end.reason {
                    ffi::MPV_END_FILE_REASON_ERROR => Some(error_string(lib, end.error)),
                    // Nobody loads such a list, and its entries would report to nobody.
                    ffi::MPV_END_FILE_REASON_REDIRECT => Some("read as a list of files".into()),
                    _ => None,
                };
                if let Some(failure) = failure {
                    log::warn!("mpv: file failed: {failure}");
                    shared.tell(&shared.on_failed, end.playlist_entry_id);
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playback_numbers_count_drops_since_the_last_line() {
        let state = MpvState {
            estimated_vf_fps: Some(59.94),
            frame_drop_count: Some(12),
            demuxer_cache_duration: Some(4.25),
            ..Default::default()
        };
        assert_eq!(stats_line(3, &state, 10), "mpv#3: 59.9 fps, 2 frames dropped, 4.2 s buffered");
        assert_eq!(stats_line(3, &MpvState::default(), 10), "mpv#3: ? fps, 0 frames dropped, ? s buffered");
    }

    #[test]
    fn mpv_is_verbose_only_with_detailed_logging() {
        assert_eq!(mpv_log_request(false), c"info");
        assert_eq!(mpv_log_request(true), c"v");
    }

    #[test]
    fn dropping_the_last_session_inside_its_state_callback_destroys_the_core() {
        if libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        let mut options = mpv_options(VideoDecode::Software);
        options.retain(|(k, _)| *k != "vo");
        options.extend([("vo", "null"), ("ao", "null")]);
        let session = Arc::new(MpvSession::with_options(&options).expect("mpv session"));
        let slot: Arc<Mutex<Option<Arc<MpvSession>>>> = Arc::default();
        let (tx, rx) = std::sync::mpsc::channel();
        {
            let slot = slot.clone();
            session.on_state(Box::new(move |state| {
                if state.paused != Some(true) {
                    return;
                }
                let Some(session) = lock(&slot).take() else {
                    return;
                };
                assert!(!session.raw().is_null());
                // The last strong reference: Drop -> shutdown runs on the event thread itself.
                drop(session);
                // Reached only if shutdown returned without panicking; its self-thread path always destroys.
                let _ = tx.send(std::thread::current().name().map(str::to_owned));
            }));
        }
        {
            // The callback waits on the slot until the test's only reference is in it.
            let mut guard = lock(&slot);
            session.set("pause", "yes").expect("pause");
            *guard = Some(session);
        }
        let thread = rx
            .recv_timeout(std::time::Duration::from_secs(5))
            .expect("session dropped in its callback");
        assert_eq!(thread.as_deref(), Some("mpv-events"));
    }

    #[test]
    fn software_decode_disables_hwdec() {
        let hw = mpv_options(VideoDecode::Hardware);
        let sw = mpv_options(VideoDecode::Software);
        assert!(hw.contains(&("hwdec", "auto-safe")));
        assert!(sw.contains(&("hwdec", "no")));
        assert!(!sw.contains(&("hwdec", "auto-safe")));
        // Everything but hwdec is the same.
        let rest = |o: &[(&'static str, &'static str)]| {
            o.iter()
                .filter(|(k, _)| *k != "hwdec")
                .cloned()
                .collect::<Vec<_>>()
        };
        assert_eq!(rest(&hw), rest(&sw));
        for expected in [
            ("vo", "libmpv"),
            ("keep-open", "yes"),
            ("rebase-start-time", "no"),
            ("cache", "yes"),
            ("demuxer-readahead-secs", "30"),
            ("demuxer-max-bytes", "64MiB"),
            ("audio-pitch-correction", "yes"),
            ("idle", "yes"),
        ] {
            assert!(hw.contains(&expected), "missing {expected:?}");
        }
    }

    #[test]
    fn options_never_enable_terminal() {
        for decode in [VideoDecode::Hardware, VideoDecode::Software] {
            let terminal: Vec<_> = mpv_options(decode)
                .into_iter()
                .filter(|(k, _)| *k == "terminal")
                .collect();
            assert_eq!(terminal, vec![("terminal", "no")]);
        }
    }

    #[test]
    fn redacts_tokens_and_urls_in_mpv_lines() {
        let line = "[ffmpeg] Opening 'https://stream.kick.example/live/abc/index.m3u8?token=eyJhbGciOiJIUzI1NiJ9.payload.sig&x=1' failed";
        let out = redact_mpv_line(line);
        assert!(
            out.contains("https://stream.kick.example/live/abc/index.m3u8"),
            "{out}"
        );
        assert!(!out.contains("eyJ"), "{out}");
        assert!(!out.contains("x=1"), "{out}");
        assert!(!out.contains('?'), "{out}");

        let out = redact_mpv_line("Playing: sidekick-hls://7?secret=abc#frag");
        assert_eq!(out, "Playing: sidekick-hls://7");

        let out = redact_mpv_line("http://a.b/c?d=e and Authorization: Bearer abc.def");
        assert!(out.starts_with("http://a.b/c and"), "{out}");
        assert!(!out.contains("abc.def"), "{out}");

        // A line without URLs or secrets is unchanged.
        assert_eq!(
            redact_mpv_line("Using hardware decoding (vaapi)."),
            "Using hardware decoding (vaapi)."
        );
    }
}

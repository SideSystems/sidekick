//! The render thread's loop, apart from EGL so it can be tested: it sleeps until mpv has a frame or the geometry
//! changes, resizes the buffer when its size changes, draws, and reports the size it presented.

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::Duration;

pub use super::geometry::Geometry;

/// Videos drawn since the last perf log line, here and in the GL areas.
pub static VIDEO_RENDERS: AtomicU64 = AtomicU64::new(0);

/// Draws that fail in a row before the loop gives up (the caller then falls back to the GL area).
pub const MAX_FAILED_DRAWS: u32 = 3;

/// The longest the loop sleeps without looking at `quit` or polling mpv.
const WAIT: Duration = Duration::from_millis(250);

/// What the render thread draws with.
pub trait Renderer {
    /// Resizes the buffer to `w`×`h` device px.
    fn resize(&mut self, w: i32, h: i32);
    /// Whether mpv has a new frame (`mpv_render_context_update`); called on every wake.
    fn new_frame(&mut self) -> bool;
    /// Renders the current frame for `g` and presents it.
    fn draw(&mut self, g: &Geometry) -> Result<(), String>;
}

#[derive(Default)]
struct Pending {
    geometry: Geometry,
    dirty: bool,
}

/// What the main thread and mpv's callback share with the render thread.
#[derive(Default)]
pub struct Shared {
    pending: Mutex<Pending>,
    wake: Condvar,
    quit: AtomicBool,
    presented: Mutex<(i32, i32)>,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

impl Shared {
    /// New geometry from the main thread; wakes the loop.
    pub fn set_geometry(&self, g: Geometry) {
        let mut p = lock(&self.pending);
        p.geometry = g;
        p.dirty = true;
        self.wake.notify_one();
    }

    /// mpv has something to draw.
    pub fn wake(&self) {
        lock(&self.pending).dirty = true;
        self.wake.notify_one();
    }

    /// Ends the loop at its next wake (at once if it sleeps).
    pub fn quit(&self) {
        self.quit.store(true, Ordering::SeqCst);
        let _guard = lock(&self.pending);
        self.wake.notify_one();
    }

    pub fn quitting(&self) -> bool {
        self.quit.load(Ordering::SeqCst)
    }

    /// The buffer size (device px) last presented; `(0, 0)` before the first frame.
    pub fn presented(&self) -> (i32, i32) {
        *lock(&self.presented)
    }

    /// Waits for a wake, `quit`, or `WAIT`; returns the geometry to draw with.
    fn next(&self) -> Geometry {
        let mut p = lock(&self.pending);
        if !p.dirty && !self.quitting() {
            p = self.wake.wait_timeout(p, WAIT).unwrap_or_else(|e| e.into_inner()).0;
        }
        p.dirty = false;
        p.geometry
    }
}

/// Runs until `shared.quit()` (`Ok`) or `MAX_FAILED_DRAWS` failed draws in a row (the last error). `on_presented`
/// gets each new presented buffer size, after the draw that presented it.
pub fn run_loop<R: Renderer>(shared: &Shared, r: &mut R, on_presented: &dyn Fn((i32, i32))) -> Result<(), String> {
    let mut size = None;
    let mut failures = 0;
    loop {
        let g = shared.next();
        if shared.quitting() {
            return Ok(());
        }
        let new = r.new_frame();
        let want = g.buffer_size();
        let resized = size != Some(want);
        if resized {
            r.resize(want.0, want.1);
            size = Some(want);
        }
        if !new && !resized {
            continue;
        }
        match r.draw(&g) {
            Ok(()) => {
                failures = 0;
                VIDEO_RENDERS.fetch_add(1, Ordering::Relaxed);
                let changed = {
                    let mut presented = lock(&shared.presented);
                    std::mem::replace(&mut *presented, want) != want
                };
                if changed {
                    on_presented(want);
                }
            }
            Err(e) => {
                failures += 1;
                if failures >= MAX_FAILED_DRAWS {
                    return Err(e);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_player::surface::rect::CssRect;
    use std::collections::VecDeque;
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    #[derive(Default)]
    struct Log {
        frames: VecDeque<bool>,
        fail: bool,
        polls: usize,
        sizes: Vec<(i32, i32)>,
        draws: usize,
    }

    struct Fake(Arc<Mutex<Log>>);

    impl Renderer for Fake {
        fn resize(&mut self, w: i32, h: i32) {
            self.0.lock().unwrap().sizes.push((w, h));
        }
        fn new_frame(&mut self) -> bool {
            let mut l = self.0.lock().unwrap();
            l.polls += 1;
            l.frames.pop_front().unwrap_or(false)
        }
        fn draw(&mut self, _: &Geometry) -> Result<(), String> {
            let mut l = self.0.lock().unwrap();
            l.draws += 1;
            if l.fail { Err("swap failed".into()) } else { Ok(()) }
        }
    }

    fn visible(w: i32, h: i32) -> Geometry {
        Geometry { w, h, rel: CssRect::default(), scale: 1, visible: true }
    }

    struct Running {
        shared: Arc<Shared>,
        log: Arc<Mutex<Log>>,
        presented: Arc<Mutex<Vec<(i32, i32)>>>,
        thread: std::thread::JoinHandle<Result<(), String>>,
    }

    fn start(log: Log) -> Running {
        let shared = Arc::new(Shared::default());
        let log = Arc::new(Mutex::new(log));
        let presented = Arc::new(Mutex::new(Vec::new()));
        let (s, l, p) = (shared.clone(), log.clone(), presented.clone());
        let thread = std::thread::spawn(move || {
            let mut fake = Fake(l);
            run_loop(&s, &mut fake, &|size| p.lock().unwrap().push(size))
        });
        Running { shared, log, presented, thread }
    }

    fn wait_until(what: impl Fn() -> bool) {
        let t = Instant::now();
        while !what() {
            assert!(t.elapsed() < Duration::from_secs(2), "timed out");
            std::thread::sleep(Duration::from_millis(2));
        }
    }

    fn stop(r: Running) -> Result<(), String> {
        r.shared.quit();
        r.thread.join().unwrap()
    }

    #[test]
    fn presented_frames_count_for_the_performance_log() {
        let before = VIDEO_RENDERS.load(Ordering::Relaxed);
        let r = start(Log::default());
        r.shared.set_geometry(visible(640, 360));
        wait_until(|| VIDEO_RENDERS.load(Ordering::Relaxed) > before);
        stop(r).unwrap();
    }

    #[test]
    fn loop_draws_only_new_frames() {
        let r = start(Log::default());
        r.shared.set_geometry(visible(640, 360));
        wait_until(|| r.log.lock().unwrap().draws == 1);
        for frame in [true, false] {
            let polls = { let mut l = r.log.lock().unwrap(); l.frames.push_back(frame); l.polls };
            r.shared.wake();
            wait_until(|| r.log.lock().unwrap().polls > polls);
        }
        assert_eq!(r.log.lock().unwrap().draws, 2);
        stop(r).unwrap();
    }

    #[test]
    fn loop_resizes_only_on_size_change() {
        let r = start(Log::default());
        for _ in 0..3 {
            let polls = r.log.lock().unwrap().polls;
            r.shared.set_geometry(visible(640, 360));
            wait_until(|| r.log.lock().unwrap().polls > polls);
        }
        assert_eq!(r.log.lock().unwrap().sizes, vec![(640, 360)]);
        stop(r).unwrap();
    }

    #[test]
    fn loop_hidden_geometry_uses_1x1() {
        let r = start(Log::default());
        r.shared.set_geometry(Geometry::default());
        wait_until(|| !r.log.lock().unwrap().sizes.is_empty());
        assert_eq!(r.log.lock().unwrap().sizes, vec![(1, 1)]);
        stop(r).unwrap();
    }

    #[test]
    fn loop_quits_within_300ms() {
        let r = start(Log::default());
        std::thread::sleep(Duration::from_millis(20));
        let t = Instant::now();
        assert_eq!(stop(r), Ok(()));
        assert!(t.elapsed() < Duration::from_millis(300), "{:?}", t.elapsed());
    }

    #[test]
    fn loop_gives_up_after_three_failed_draws() {
        let r = start(Log { fail: true, ..Log::default() });
        r.shared.set_geometry(visible(640, 360));
        for _ in 0..MAX_FAILED_DRAWS {
            r.log.lock().unwrap().frames.push_back(true);
            r.shared.wake();
            std::thread::sleep(Duration::from_millis(10));
        }
        let result = r.thread.join().unwrap();
        assert_eq!(result, Err("swap failed".to_string()));
        assert_eq!(r.log.lock().unwrap().draws as u32, MAX_FAILED_DRAWS);
    }

    #[test]
    fn loop_reports_presented_size_once_per_change() {
        let r = start(Log::default());
        r.shared.set_geometry(visible(640, 360));
        wait_until(|| r.log.lock().unwrap().draws == 1);
        let polls = { let mut l = r.log.lock().unwrap(); l.frames.push_back(true); l.polls };
        r.shared.wake();
        wait_until(|| r.log.lock().unwrap().draws == 2 && r.log.lock().unwrap().polls > polls);
        assert_eq!(*r.presented.lock().unwrap(), vec![(640, 360)]);
        assert_eq!(r.shared.presented(), (640, 360));
        stop(r).unwrap();
    }
}

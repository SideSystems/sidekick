//! The native player's controller (Linux): loader sessions, the PTS→wall-clock timeline, and the
//! `native-player://…` events. The Tauri commands in `commands.rs` call into it.
//!
//! One player at a time. Each open, seek and go-live starts a new loader session
//! (`sidekick-hls://<id>`); events from an older session are dropped.
//!
//! Threading: `open` and `set_rect` run on the GTK main thread (the core and its render context are
//! created there; the rect must apply before the next frame). The rest only call mpv's thread-safe
//! client API and the loader. mpv's state callback (its event thread) and the loader's event task
//! (Tauri's async runtime) share [`Live`] behind a mutex; commands take `PLAYBACK` before `LIVE`,
//! the others take `LIVE` alone. URLs are never logged: they are signed.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use reqwest::Url;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver};

use super::hls::abr::Preference;
use super::hls::loader::{self, LoaderConfig, LoaderEvent, LoaderHandle, StartAt};
use super::hls::playlist::Variant;
use super::hls::timeline::{SegmentInfo, Timeline};
use super::mpv::{MpvSession, MpvState};
use super::surface::CssRect;
use super::{protocol, surface};

pub const STATE: &str = "native-player://state";
pub const QUALITIES: &str = "native-player://qualities";
pub const NEEDS_NEW_SOURCE: &str = "native-player://needs-new-source";
pub const ENDED: &str = "native-player://ended";
pub const FATAL: &str = "native-player://fatal";

/// State events at most this often, unless something discrete (pause, eof, idle, …) changed.
const STATE_INTERVAL: Duration = Duration::from_millis(250);
/// Timeline entries this far behind the playback position are dropped.
const PRUNE_BEHIND_S: f64 = 60.0;
/// 33-bit PTS at 90 kHz wraps after this many seconds.
const PTS_WRAP_S: f64 = 8_589_934_592.0 / 90_000.0;
/// Two segments whose PDT and PTS gaps differ by more than this are on different timelines.
const DISCONTINUITY_S: f64 = 1.0;

// ---- events -------------------------------------------------------------------------------------------------

type Emit = Box<dyn Fn(&str, serde_json::Value) + Send + Sync>;
static EMIT: OnceLock<Emit> = OnceLock::new();

/// Where events go: the app's webviews. Set once, at install.
pub fn set_emitter<R: Runtime>(app: AppHandle<R>) {
    let _ = EMIT.set(Box::new(move |event, payload| {
        if let Err(e) = app.emit(event, payload) {
            log::warn!("native player: could not emit {event}: {e}");
        }
    }));
}

fn emit(event: &str, payload: impl Serialize) {
    let Some(emit) = EMIT.get() else { return };
    match serde_json::to_value(payload) {
        Ok(value) => emit(event, value),
        Err(e) => log::warn!("native player: {event} payload: {e}"),
    }
}

#[derive(Serialize)]
struct Fatal<'a> {
    message: &'a str,
}

pub fn emit_fatal(message: &str) {
    emit(FATAL, Fatal { message });
}

/// `native-player://state`: mpv's observed properties plus where playback is in wall-clock time.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatePayload {
    #[serde(flatten)]
    pub state: MpvState,
    /// Wall clock (Unix ms) of the frame at `timePos`; `null` while unknown.
    pub wall_ms: Option<i64>,
    /// Wall clock of the live playlist's end (prefetch included).
    pub live_edge_ms: Option<i64>,
    /// Index into the last `native-player://qualities` list of the variant being loaded.
    pub variant: Option<usize>,
    /// Seconds buffered ahead of `timePos` (mpv's `demuxer-cache-duration`).
    pub buffer_ahead_s: Option<f64>,
}

/// One entry of `native-player://qualities`; `level` is the variant index used by `variant`.
#[derive(Debug, PartialEq, Serialize)]
pub struct Quality {
    pub level: usize,
    pub height: u32,
    pub label: String,
}

/// The variants as the web player lists them (`labelFor` in hlsEngine.ts): known heights only, tallest first,
/// the frame rate in the label above 30 fps.
pub fn qualities(variants: &[Variant]) -> Vec<Quality> {
    let mut list: Vec<Quality> = variants
        .iter()
        .enumerate()
        .filter(|(_, v)| v.height > 0)
        .map(|(level, v)| {
            let fps = v.fps.round() as i64;
            let label = if fps > 30 {
                format!("{}p{fps}", v.height)
            } else {
                format!("{}p", v.height)
            };
            Quality {
                level,
                height: v.height,
                label,
            }
        })
        .collect();
    list.sort_by_key(|q| std::cmp::Reverse(q.height));
    list
}

/// Whether `next` starts a new timeline (an encoder restart, the recording handing over to live): its PTS gap
/// from `prev` (modulo the 33-bit wrap) doesn't match their PDT gap.
pub fn is_discontinuity(prev: &SegmentInfo, next: &SegmentInfo) -> bool {
    let wall_s = (next.pdt_ms - prev.pdt_ms) as f64 / 1000.0;
    let mut pts_s = next.first_pts_s - prev.first_pts_s;
    pts_s -= (pts_s / PTS_WRAP_S).round() * PTS_WRAP_S;
    (wall_s - pts_s).abs() > DISCONTINUITY_S
}

/// The properties whose change is sent at once rather than at the next 4 Hz slot.
#[derive(Debug, PartialEq)]
struct Discrete {
    paused: Option<bool>,
    paused_for_cache: Option<bool>,
    eof_reached: Option<bool>,
    idle_active: Option<bool>,
    mute: Option<bool>,
    volume: Option<f64>,
    speed: Option<f64>,
}

impl From<&MpvState> for Discrete {
    fn from(s: &MpvState) -> Self {
        Discrete {
            paused: s.paused,
            paused_for_cache: s.paused_for_cache,
            eof_reached: s.eof_reached,
            idle_active: s.idle_active,
            mute: s.mute,
            volume: s.volume,
            speed: s.speed,
        }
    }
}

/// Rate limit for state events.
#[derive(Debug, Default)]
pub struct Throttle {
    last: Option<(Instant, Discrete)>,
}

impl Throttle {
    /// Whether `state` should be sent `now`; records it if so.
    pub fn due(&mut self, state: &MpvState, now: Instant) -> bool {
        let discrete = Discrete::from(state);
        let due = match &self.last {
            None => true,
            Some((at, last)) => {
                *last != discrete || now.saturating_duration_since(*at) >= STATE_INTERVAL
            }
        };
        if due {
            self.last = Some((now, discrete));
        }
        due
    }
}

// ---- shared state -------------------------------------------------------------------------------------------

/// What the event paths share: the current loader session and what it reported.
#[derive(Default)]
struct Live {
    /// The current loader session; 0 when nothing plays.
    id: u64,
    timeline: Timeline,
    last_segment: Option<SegmentInfo>,
    live_edge_ms: Option<i64>,
    variant: Option<usize>,
    throttle: Throttle,
}

impl Live {
    fn reset(&mut self, id: u64) {
        *self = Live {
            id,
            ..Live::default()
        };
    }
}

#[derive(Clone)]
struct Source {
    master_url: Url,
    recording_url: Option<Url>,
    low_latency: bool,
    preference: Option<u32>,
    audio_only: Option<u32>,
}

struct Playback {
    id: u64,
    loader: LoaderHandle,
    source: Source,
}

static PLAYBACK: Mutex<Option<Playback>> = Mutex::new(None);
static LIVE: LazyLock<Mutex<Live>> = LazyLock::new(Default::default);
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn preference(height: Option<u32>) -> Preference {
    height.map_or(Preference::Auto, Preference::Height)
}

// ---- mpv and loader events ----------------------------------------------------------------------------------

/// Routes `session`'s state to `native-player://state`. Called once per core, by the surface.
pub fn attach(session: &MpvSession) {
    session.on_state(Box::new(on_state));
}

fn on_state(state: &MpvState) {
    surface::set_picture_aspect(surface::picture_aspect(state.width, state.height));
    let payload = {
        let mut live = lock(&LIVE);
        if !live.throttle.due(state, Instant::now()) {
            return;
        }
        let wall_ms = state.time_pos.and_then(|t| {
            live.timeline.prune_before(t - PRUNE_BEHIND_S);
            live.timeline.wall_ms_at(t)
        });
        StatePayload {
            state: state.clone(),
            wall_ms,
            live_edge_ms: live.live_edge_ms,
            variant: live.variant,
            buffer_ahead_s: state.demuxer_cache_duration,
        }
    };
    emit(STATE, payload);
}

/// A state event for a change that came from the loader (subject to the same rate limit).
fn refresh_state() {
    if let Some(core) = surface::core() {
        on_state(&core.state());
    }
}

fn spawn_events(id: u64, mut events: UnboundedReceiver<LoaderEvent>) {
    tauri::async_runtime::spawn(async move {
        // Ends when the loader drops its sender (it finished or was stopped).
        while let Some(event) = events.recv().await {
            handle_event(id, event);
        }
    });
}

fn handle_event(id: u64, event: LoaderEvent) {
    let mut live = lock(&LIVE);
    if live.id != id {
        return;
    }
    match event {
        LoaderEvent::Qualities(variants) => {
            drop(live);
            emit(QUALITIES, qualities(&variants));
        }
        LoaderEvent::Variant(index) => {
            live.variant = Some(index);
            drop(live);
            refresh_state();
        }
        LoaderEvent::Segment(segment) => {
            if live
                .last_segment
                .as_ref()
                .is_some_and(|prev| is_discontinuity(prev, &segment))
            {
                log::info!("native player: timeline restarts at seq {}", segment.seq);
                live.timeline = Timeline::new();
            }
            live.timeline.push(segment.clone());
            live.last_segment = Some(segment);
        }
        LoaderEvent::LiveEdge { pdt_ms } => {
            live.live_edge_ms = Some(pdt_ms);
            drop(live);
            refresh_state();
        }
        LoaderEvent::Ended => {
            drop(live);
            emit(ENDED, ());
        }
        LoaderEvent::NeedsNewSource => {
            drop(live);
            emit(NEEDS_NEW_SOURCE, ());
        }
    }
}

// ---- playback -----------------------------------------------------------------------------------------------

/// Starts a new loader session for `source` at `at` and loads it, replacing the current one.
fn start(
    core: &MpvSession,
    current: &mut Option<Playback>,
    source: Source,
    at: StartAt,
) -> Result<(), String> {
    stop(current);
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    lock(&LIVE).reset(id);
    let (tx, rx) = unbounded_channel();
    let cfg = LoaderConfig {
        master_url: source.master_url.clone(),
        recording_url: source.recording_url.clone(),
        low_latency: source.low_latency,
        preference: preference(source.preference),
        audio_only: source.audio_only,
        start: at,
    };
    let loader = match loader::start(cfg, tx) {
        Ok(loader) => loader,
        Err(e) => {
            lock(&LIVE).reset(0);
            return Err(e);
        }
    };
    spawn_events(id, rx);
    protocol::open_session(id, loader.queue.clone());
    if let Err(e) = core.load(&protocol::uri(id)) {
        loader.stop();
        protocol::close_session(id);
        lock(&LIVE).reset(0);
        return Err(e);
    }
    *current = Some(Playback { id, loader, source });
    Ok(())
}

/// Stops the current loader session, if any. The loader is always stopped: mpv may not close a stream it opened
/// just before being told to load another.
fn stop(current: &mut Option<Playback>) {
    if let Some(old) = current.take() {
        old.loader.stop();
        protocol::close_session(old.id);
    }
    lock(&LIVE).reset(0);
}

/// Stops playback without touching mpv: the surface is about to destroy the core.
pub fn teardown() {
    stop(&mut lock(&PLAYBACK));
}

fn parse_recording(url: Option<String>) -> Option<Url> {
    let url = url?;
    match super::https_url(&url) {
        Some(url) => Some(url),
        None => {
            log::warn!("native player: invalid recording URL; seeking without it");
            None
        }
    }
}

fn playing_core() -> Result<std::sync::Arc<MpvSession>, String> {
    surface::core().ok_or_else(|| "the native player is not ready".to_string())
}

pub fn open(
    url: String,
    low_latency: bool,
    preference: Option<u32>,
    audio_only: Option<u32>,
    recording_url: Option<String>,
) -> Result<(), String> {
    let master_url = super::https_url(&url).ok_or("invalid stream URL")?;
    let source = Source {
        master_url,
        recording_url: parse_recording(recording_url),
        low_latency,
        preference,
        audio_only,
    };
    surface::on_main(move || {
        let core = surface::ensure_core()?;
        // pause and speed outlive a file in mpv; a new channel starts playing at normal speed.
        core.set("pause", "no")?;
        core.set("speed", "1")?;
        let af = lock(&AUDIO_FILTER).clone();
        if let Err(e) = core.set("af", &af) {
            // A missing ffmpeg filter must not stop the stream: it plays without the enhancer.
            log::warn!("native player: could not set the sound enhancer: {e}");
        }
        start(&core, &mut lock(&PLAYBACK), source, StartAt::LiveEdge)
    })?
}

pub fn close() -> Result<(), String> {
    stop(&mut lock(&PLAYBACK));
    match surface::core() {
        Some(core) => core.command(&["stop"]),
        None => Ok(()),
    }
}

pub fn set_rect(rect: CssRect) -> Result<(), String> {
    surface::on_main(move || surface::set_rect(rect))
}

pub fn set(
    paused: Option<bool>,
    volume: Option<f64>,
    muted: Option<bool>,
    rate: Option<f64>,
) -> Result<(), String> {
    if volume.is_some_and(|v| !(0.0..=100.0).contains(&v)) {
        return Err("volume must be between 0 and 100".into());
    }
    if rate.is_some_and(|r| !(0.01..=100.0).contains(&r)) {
        return Err("rate must be between 0.01 and 100".into());
    }
    let core = playing_core()?;
    let flag = |b: bool| if b { "yes" } else { "no" };
    if let Some(paused) = paused {
        core.set("pause", flag(paused))?;
    }
    if let Some(volume) = volume {
        core.set("volume", &volume.to_string())?;
    }
    if let Some(muted) = muted {
        core.set("mute", flag(muted))?;
    }
    if let Some(rate) = rate {
        core.set("speed", &rate.to_string())?;
    }
    Ok(())
}

/// The enhancer's `af` value; mpv's `af` outlives files but not the core, so each open sets it again.
static AUDIO_FILTER: Mutex<String> = Mutex::new(String::new());

pub fn set_audio(audio: Option<super::audio_filter::AudioShape>) -> Result<(), String> {
    let chain = match audio {
        Some(shape) => super::audio_filter::af_chain(&shape)?,
        None => String::new(),
    };
    {
        let mut current = lock(&AUDIO_FILTER);
        if *current == chain {
            return Ok(());
        }
        *current = chain.clone();
    }
    // Before the first open there is no core yet: `open` applies the stored chain.
    match surface::core() {
        Some(core) => core.set("af", &chain),
        None => Ok(()),
    }
}

pub fn set_quality(preference: Option<u32>, audio_only: Option<u32>) -> Result<(), String> {
    let mut current = lock(&PLAYBACK);
    let playback = current.as_mut().ok_or("nothing is playing")?;
    playback.source.preference = preference;
    playback.source.audio_only = audio_only;
    playback
        .loader
        .set_preference(self::preference(preference), audio_only);
    Ok(())
}

fn restart(at: StartAt) -> Result<(), String> {
    let core = playing_core()?;
    let mut current = lock(&PLAYBACK);
    let source = current.as_ref().ok_or("nothing is playing")?.source.clone();
    start(&core, &mut current, source, at)
}

pub fn seek_wall(wall_ms: i64) -> Result<(), String> {
    restart(StartAt::Wall(wall_ms))
}

pub fn go_live() -> Result<(), String> {
    restart(StartAt::LiveEdge)
}

pub fn set_recording(url: Option<String>) -> Result<(), String> {
    let url = parse_recording(url);
    if let Some(playback) = lock(&PLAYBACK).as_mut() {
        playback.source.recording_url = url;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_player::surface::CssClip;

    fn variant(height: u32, fps: f64) -> Variant {
        Variant {
            uri: Url::parse("https://example.com/v.m3u8").unwrap(),
            bandwidth: 1,
            height,
            fps,
            name: format!("{height}"),
        }
    }

    fn segment(seq: u64, pdt_ms: i64, first_pts_s: f64) -> SegmentInfo {
        SegmentInfo {
            seq,
            pdt_ms,
            duration_s: 2.0,
            first_pts_s,
            variant: 0,
        }
    }

    #[test]
    fn qualities_follow_label_for_tallest_first() {
        let list = qualities(&[
            variant(480, 30.0),
            variant(1080, 59.94),
            variant(0, 0.0),
            variant(720, 60.0),
        ]);
        let labels: Vec<_> = list
            .iter()
            .map(|q| (q.level, q.height, q.label.as_str()))
            .collect();
        assert_eq!(
            labels,
            [(1, 1080, "1080p60"), (3, 720, "720p60"), (0, 480, "480p")]
        );
        let json = serde_json::to_value(&list[0]).unwrap();
        assert_eq!(
            json,
            serde_json::json!({ "level": 1, "height": 1080, "label": "1080p60" })
        );
    }

    #[test]
    fn discontinuity_is_a_pts_gap_that_disagrees_with_the_pdt_gap() {
        let prev = segment(1, 10_000, 100.0);
        assert!(!is_discontinuity(&prev, &segment(2, 12_000, 102.0)));
        assert!(
            !is_discontinuity(&prev, &segment(2, 12_000, 102.4)),
            "PTS jitter is not a discontinuity"
        );
        assert!(
            is_discontinuity(&prev, &segment(2, 12_000, 5.0)),
            "PTS restarted"
        );
        assert!(
            is_discontinuity(&prev, &segment(2, 60_000, 102.0)),
            "wall clock jumped"
        );
        // Across the 33-bit wrap the PTS gap is still 2 s.
        let before_wrap = segment(1, 10_000, PTS_WRAP_S - 1.0);
        assert!(!is_discontinuity(&before_wrap, &segment(2, 12_000, 1.0)));
    }

    #[test]
    fn state_events_are_limited_to_4_hz_except_discrete_changes() {
        let mut throttle = Throttle::default();
        let t0 = Instant::now();
        let mut state = MpvState {
            paused: Some(false),
            time_pos: Some(1.0),
            ..MpvState::default()
        };
        assert!(throttle.due(&state, t0), "the first state goes out");
        state.time_pos = Some(1.1);
        assert!(!throttle.due(&state, t0 + Duration::from_millis(100)));
        state.paused = Some(true);
        assert!(
            throttle.due(&state, t0 + Duration::from_millis(120)),
            "pause goes out at once"
        );
        state.eof_reached = Some(true);
        assert!(
            throttle.due(&state, t0 + Duration::from_millis(130)),
            "eof goes out at once"
        );
        state.idle_active = Some(true);
        assert!(
            throttle.due(&state, t0 + Duration::from_millis(140)),
            "idle goes out at once"
        );
        state.time_pos = Some(1.2);
        assert!(!throttle.due(&state, t0 + Duration::from_millis(300)));
        assert!(
            throttle.due(&state, t0 + Duration::from_millis(390)),
            "250 ms after the last one"
        );
    }

    #[test]
    fn state_payload_is_camel_case_with_the_wall_clock_fields() {
        let payload = StatePayload {
            state: MpvState {
                time_pos: Some(3.5),
                paused_for_cache: Some(false),
                ..MpvState::default()
            },
            wall_ms: Some(1_700_000_000_000),
            live_edge_ms: None,
            variant: Some(2),
            buffer_ahead_s: Some(4.0),
        };
        let json = serde_json::to_value(&payload).unwrap();
        assert_eq!(json["timePos"], 3.5);
        assert_eq!(json["pausedForCache"], false);
        assert_eq!(json["wallMs"], 1_700_000_000_000_i64);
        assert_eq!(json["liveEdgeMs"], serde_json::Value::Null);
        assert_eq!(json["variant"], 2);
        assert_eq!(json["bufferAheadS"], 4.0);
    }

    #[test]
    fn css_rect_deserializes_from_the_page() {
        let rect: CssRect = serde_json::from_value(serde_json::json!({
            "x": 1.5, "y": 2.0, "w": 640.0, "h": 360.0, "radius": 12.0, "visible": true
        }))
        .unwrap();
        assert_eq!(
            rect,
            CssRect {
                x: 1.5,
                y: 2.0,
                w: 640.0,
                h: 360.0,
                radius: 12.0,
                visible: true,
                clip: None,
            }
        );
        let clipped: CssRect = serde_json::from_value(serde_json::json!({
            "x": 1.5, "y": 2.0, "w": 640.0, "h": 360.0, "radius": 12.0, "visible": true,
            "clip": { "x": 1.5, "y": 80.0, "w": 640.0, "h": 282.0 }
        }))
        .unwrap();
        assert_eq!(
            clipped.clip,
            Some(CssClip {
                x: 1.5,
                y: 80.0,
                w: 640.0,
                h: 282.0
            })
        );
    }

    #[test]
    fn stale_loader_events_are_ignored() {
        lock(&LIVE).reset(7);
        handle_event(6, LoaderEvent::LiveEdge { pdt_ms: 1 });
        assert_eq!(lock(&LIVE).live_edge_ms, None);
        handle_event(7, LoaderEvent::Segment(segment(1, 10_000, 100.0)));
        handle_event(7, LoaderEvent::Segment(segment(2, 12_000, 102.0)));
        assert_eq!(lock(&LIVE).timeline.wall_ms_at(101.0), Some(11_000));
        // A discontinuity starts the timeline over.
        handle_event(7, LoaderEvent::Segment(segment(3, 14_000, 5.0)));
        assert_eq!(lock(&LIVE).timeline.wall_ms_at(101.0), None);
        assert_eq!(lock(&LIVE).timeline.wall_ms_at(6.0), Some(15_000));
        lock(&LIVE).reset(0);
    }
}

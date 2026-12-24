//! The native player's controller (Linux): loader sessions, the PTS→wall-clock timeline, and the
//! `native-player://…` events. The Tauri commands in `commands.rs` call into it.
//!
//! Players have IDs, chosen by the page; [`Players`] says which core each one has, and every event names its player.
//! The surface can draw one core only, so opening a player still stops the one that plays (`make_room`).
//! Each open, seek and go-live starts a new loader session (`sidekick-hls://<id>`); events from an
//! older session, or for a player that is not open, are dropped.
//!
//! Threading: whatever opens or closes a player, and `set_rect`, runs on the GTK main thread (the
//! core and its render context are created there; the rect must apply before the next frame). The
//! rest only call mpv's thread-safe client API and the loader. mpv's state callback (its event
//! thread) and the loader's event task (Tauri's async runtime) share [`Live`] behind a mutex;
//! commands take `PLAYBACK` before `LIVE`, the others take `LIVE` alone. `PLAYERS` and `SOUND` are
//! only held for a lookup or a change, never while taking another lock or calling mpv or GTK.
//! URLs are never logged: they are signed.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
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
use super::players::{PlayerId, Players};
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

/// The payload of an event that only names its player.
#[derive(Serialize)]
struct Whose {
    player: PlayerId,
}

#[derive(Serialize)]
struct Fatal<'a> {
    player: PlayerId,
    message: &'a str,
}

/// `native-player://qualities`.
#[derive(Serialize)]
struct Qualities {
    player: PlayerId,
    qualities: Vec<Quality>,
}

/// Tells each of `players` that the native player can't go on.
pub fn emit_fatal(players: &[PlayerId], message: &str) {
    for &player in players {
        emit(FATAL, Fatal { player, message });
    }
}

/// `native-player://state`: mpv's observed properties plus where playback is in wall-clock time.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatePayload {
    pub player: PlayerId,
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

/// What the event paths share of one player: its current loader session and what that reported.
#[derive(Default)]
struct Live {
    /// The current loader session; 0 when nothing plays.
    id: u64,
    /// The core may be one another player used, and mpv may still report that one's last file. Until this player's
    /// stream is found.
    others_file: bool,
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
            others_file: self.others_file,
            ..Live::default()
        };
    }

    /// The state event for `state`, `None` when it is not due.
    fn payload(&mut self, player: PlayerId, state: &MpvState, now: Instant) -> Option<StatePayload> {
        if self.id == 0 {
            return None;
        }
        let state = if self.others_file {
            without_file(state)
        } else {
            state.clone()
        };
        if !self.throttle.due(&state, now) {
            return None;
        }
        let wall_ms = state.time_pos.and_then(|t| {
            self.timeline.prune_before(t - PRUNE_BEHIND_S);
            self.timeline.wall_ms_at(t)
        });
        Some(StatePayload {
            player,
            wall_ms,
            live_edge_ms: self.live_edge_ms,
            variant: self.variant,
            buffer_ahead_s: state.demuxer_cache_duration,
            state,
        })
    }
}

/// `state` with only what belongs to the core, not to the file it plays.
fn without_file(state: &MpvState) -> MpvState {
    MpvState {
        paused: state.paused,
        speed: state.speed,
        volume: state.volume,
        mute: state.mute,
        idle_active: state.idle_active,
        ..MpvState::default()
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

/// The sound a player asked for. Kept for its opens: the page sends it before the first one, and a core that another
/// player used has that one's.
#[derive(Clone, Debug, PartialEq)]
struct Sound {
    /// The enhancer's `af` value; empty: off.
    af: String,
    /// mpv's scale, 0–100.
    volume: f64,
    muted: bool,
}

impl Default for Sound {
    fn default() -> Self {
        Sound {
            af: String::new(),
            volume: 100.0,
            muted: false,
        }
    }
}

type Playbacks = BTreeMap<PlayerId, Playback>;

/// The open players' cores and the spare. The surface owns the core (it frees the render context first).
static PLAYERS: Mutex<Players<Arc<MpvSession>>> = Mutex::new(Players::new());
/// What each player plays.
static PLAYBACK: Mutex<Playbacks> = Mutex::new(BTreeMap::new());
/// An entry for each player from its open to its close.
static LIVE: Mutex<BTreeMap<PlayerId, Live>> = Mutex::new(BTreeMap::new());
/// Until the page closes the player, opened or not.
static SOUND: Mutex<BTreeMap<PlayerId, Sound>> = Mutex::new(BTreeMap::new());
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

fn preference(height: Option<u32>) -> Preference {
    height.map_or(Preference::Auto, Preference::Height)
}

// ---- mpv and loader events ----------------------------------------------------------------------------------

/// Routes `core`'s state to `player`'s `native-player://state`, and no longer to the player that had it before.
fn attach(core: &MpvSession, player: PlayerId) {
    core.on_state(Box::new(move |state| on_state(player, state)));
}

/// The surface made a core: it waits for the next player.
pub fn add_spare(core: Arc<MpvSession>) {
    // Never a second one: the surface makes a core only when it has none. It keeps its own handle, so nothing is lost.
    let _ = lock(&PLAYERS).add_spare(core);
}

fn on_state(player: PlayerId, state: &MpvState) {
    surface::set_picture_aspect(surface::picture_aspect(state.width, state.height));
    let payload = lock(&LIVE)
        .get_mut(&player)
        .and_then(|live| live.payload(player, state, Instant::now()));
    if let Some(payload) = payload {
        emit(STATE, payload);
    }
}

/// A state event for a change that came from the loader (subject to the same rate limit).
fn refresh_state(player: PlayerId) {
    if let Some(core) = core_of(player) {
        on_state(player, &core.state());
    }
}

fn spawn_events(player: PlayerId, id: u64, mut events: UnboundedReceiver<LoaderEvent>) {
    tauri::async_runtime::spawn(async move {
        // Ends when the loader drops its sender (it finished or was stopped).
        while let Some(event) = events.recv().await {
            handle_event(player, id, event);
        }
    });
}

fn handle_event(player: PlayerId, id: u64, event: LoaderEvent) {
    let mut all = lock(&LIVE);
    let Some(live) = all.get_mut(&player).filter(|live| live.id == id) else {
        return;
    };
    match event {
        LoaderEvent::Qualities(variants) => {
            drop(all);
            emit(QUALITIES, Qualities { player, qualities: qualities(&variants) });
        }
        LoaderEvent::Variant(index) => {
            live.variant = Some(index);
            // It took a request to get here, and the previous player's file was stopped before that; nothing of this
            // one plays yet.
            live.others_file = false;
            drop(all);
            refresh_state(player);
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
            drop(all);
            refresh_state(player);
        }
        LoaderEvent::Ended => {
            drop(all);
            emit(ENDED, Whose { player });
        }
        LoaderEvent::NeedsNewSource => {
            drop(all);
            emit(NEEDS_NEW_SOURCE, Whose { player });
        }
    }
}

// ---- playback -----------------------------------------------------------------------------------------------

/// Starts a new loader session for `player` with `source` at `at` and loads it, replacing its current one.
fn start(
    core: &MpvSession,
    playbacks: &mut Playbacks,
    player: PlayerId,
    source: Source,
    at: StartAt,
) -> Result<(), String> {
    stop(playbacks, player);
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    set_session(player, id);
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
            set_session(player, 0);
            return Err(e);
        }
    };
    spawn_events(player, id, rx);
    protocol::open_session(id, loader.queue.clone());
    if let Err(e) = core.load(&protocol::uri(id)) {
        loader.stop();
        protocol::close_session(id);
        set_session(player, 0);
        return Err(e);
    }
    playbacks.insert(player, Playback { id, loader, source });
    Ok(())
}

/// `player`'s loader session is `id` now (0: none), with nothing reported yet.
fn set_session(player: PlayerId, id: u64) {
    lock(&LIVE).entry(player).or_default().reset(id);
}

/// Stops `player`'s loader session, if any. The loader is always stopped: mpv may not close a stream it opened just
/// before being told to load another.
fn stop(playbacks: &mut Playbacks, player: PlayerId) {
    if let Some(old) = playbacks.remove(&player) {
        old.loader.stop();
        protocol::close_session(old.id);
    }
    if let Some(live) = lock(&LIVE).get_mut(&player) {
        live.reset(0);
    }
}

/// Stops every player without touching mpv: the surface is about to destroy the core.
pub fn teardown() {
    let mut playbacks = lock(&PLAYBACK);
    for player in playbacks.keys().copied().collect::<Vec<_>>() {
        stop(&mut playbacks, player);
    }
    lock(&LIVE).clear();
    drop(playbacks);
    lock(&PLAYERS).clear();
}

/// Closes `player` in the backend: its loader and mpv stop and its core becomes the spare. What the page told about it
/// (sound, rect) stays. Nothing happens when it is not open. Main thread only.
fn stop_player(player: PlayerId) -> Result<(), String> {
    {
        let mut playbacks = lock(&PLAYBACK);
        stop(&mut playbacks, player);
        // From here on the core's events reach nobody, until another player takes it.
        lock(&LIVE).remove(&player);
    }
    let Some(core) = core_of(player) else {
        return Ok(());
    };
    let stopped = core.command(&["stop"]);
    // A core too many is only let go of here: the surface owns it.
    let _ = lock(&PLAYERS).release(player);
    stopped
}

/// The surface draws one core: whoever plays stops before `player` opens. Main thread only.
fn make_room(player: PlayerId) {
    let others = lock(&PLAYERS).ids().into_iter().filter(|&id| id != player);
    for other in others {
        log::info!("native player: player {other} stops for player {player}");
        if let Err(e) = stop_player(other) {
            log::warn!("native player: could not stop player {other}: {e}");
        }
    }
}

/// The players that are open or opening.
pub fn open_players() -> Vec<PlayerId> {
    lock(&LIVE).keys().copied().collect()
}

/// Stops every player (mpv included) and returns which. Main thread only.
pub fn stop_all() -> Vec<PlayerId> {
    let players = open_players();
    for &player in &players {
        if let Err(e) = stop_player(player) {
            log::warn!("native player: could not stop player {player}: {e}");
        }
    }
    players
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

fn core_of(player: PlayerId) -> Option<Arc<MpvSession>> {
    lock(&PLAYERS).get(player)
}

fn playing_core(player: PlayerId) -> Result<Arc<MpvSession>, String> {
    core_of(player).ok_or_else(|| "the native player is not ready".to_string())
}

/// The core for `player` to open in; stops the player that has it. Main thread only.
fn core_for(player: PlayerId) -> Result<Arc<MpvSession>, String> {
    // Before anything can fail: a fatal error goes to the players in `LIVE`.
    lock(&LIVE).entry(player).or_default();
    let core = surface::ensure_core()?;
    make_room(player);
    let known = core_of(player).is_some();
    let core = lock(&PLAYERS).take(player, || Ok(core))?;
    if !known {
        if let Some(live) = lock(&LIVE).get_mut(&player) {
            live.others_file = true;
        }
        attach(&core, player);
    }
    Ok(core)
}

/// What an open sets besides `af`. All of these outlive a file in mpv, and a reused core has the last player's.
fn open_properties(sound: &Sound) -> [(&'static str, String); 4] {
    [
        // A new channel starts playing at normal speed.
        ("pause", flag(false).into()),
        ("speed", "1".into()),
        ("volume", sound.volume.to_string()),
        ("mute", flag(sound.muted).into()),
    ]
}

fn prepare(core: &MpvSession, sound: &Sound) -> Result<(), String> {
    for (name, value) in open_properties(sound) {
        core.set(name, &value)?;
    }
    if let Err(e) = core.set("af", &sound.af) {
        // A missing ffmpeg filter must not stop the stream: it plays without the enhancer.
        log::warn!("native player: could not set the sound enhancer: {e}");
    }
    Ok(())
}

fn flag(on: bool) -> &'static str {
    if on {
        "yes"
    } else {
        "no"
    }
}

pub fn open(
    player: PlayerId,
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
        let core = core_for(player).inspect_err(|_| {
            lock(&LIVE).remove(&player);
        })?;
        surface::draw(player);
        let sound = lock(&SOUND).get(&player).cloned().unwrap_or_default();
        prepare(&core, &sound)?;
        start(&core, &mut lock(&PLAYBACK), player, source, StartAt::LiveEdge)
    })?
}

pub fn close(player: PlayerId) -> Result<(), String> {
    lock(&SOUND).remove(&player);
    surface::on_main(move || {
        let stopped = stop_player(player);
        surface::forget(player);
        stopped
    })
    // No surface: nothing was ever open.
    .unwrap_or(Ok(()))
}

pub fn close_all() -> Result<(), String> {
    lock(&SOUND).clear();
    surface::on_main(|| {
        stop_all();
        surface::forget_all();
    })
    // No surface: nothing was ever open.
    .or(Ok(()))
}

pub fn set_rect(player: PlayerId, rect: CssRect) -> Result<(), String> {
    surface::on_main(move || surface::set_rect(player, rect))
}

pub fn set(
    player: PlayerId,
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
    if volume.is_some() || muted.is_some() {
        let mut sounds = lock(&SOUND);
        let sound = sounds.entry(player).or_default();
        sound.volume = volume.unwrap_or(sound.volume);
        sound.muted = muted.unwrap_or(sound.muted);
    }
    // Before the open there is no core: it applies the stored sound, and starts unpaused at normal speed anyway.
    let Some(core) = core_of(player) else {
        return Ok(());
    };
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

pub fn set_audio(player: PlayerId, audio: Option<super::audio_filter::AudioShape>) -> Result<(), String> {
    let chain = match audio {
        Some(shape) => super::audio_filter::af_chain(&shape)?,
        None => String::new(),
    };
    {
        let mut sounds = lock(&SOUND);
        let sound = sounds.entry(player).or_default();
        if sound.af == chain {
            return Ok(());
        }
        sound.af = chain.clone();
    }
    // Before the open there is no core yet: `open` applies the stored chain.
    match core_of(player) {
        Some(core) => core.set("af", &chain),
        None => Ok(()),
    }
}

pub fn set_quality(
    player: PlayerId,
    preference: Option<u32>,
    audio_only: Option<u32>,
) -> Result<(), String> {
    let mut playbacks = lock(&PLAYBACK);
    let playback = playbacks.get_mut(&player).ok_or("nothing is playing")?;
    playback.source.preference = preference;
    playback.source.audio_only = audio_only;
    playback
        .loader
        .set_preference(self::preference(preference), audio_only);
    Ok(())
}

fn restart(player: PlayerId, at: StartAt) -> Result<(), String> {
    let core = playing_core(player)?;
    let mut playbacks = lock(&PLAYBACK);
    let source = playbacks
        .get(&player)
        .ok_or("nothing is playing")?
        .source
        .clone();
    start(&core, &mut playbacks, player, source, at)
}

pub fn seek_wall(player: PlayerId, wall_ms: i64) -> Result<(), String> {
    restart(player, StartAt::Wall(wall_ms))
}

pub fn go_live(player: PlayerId) -> Result<(), String> {
    restart(player, StartAt::LiveEdge)
}

pub fn set_recording(player: PlayerId, url: Option<String>) -> Result<(), String> {
    let url = parse_recording(url);
    if let Some(playback) = lock(&PLAYBACK).get_mut(&player) {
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
            player: 3,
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
        assert_eq!(json["player"], 3);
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

    /// The tests share the statics: each uses players of its own.
    fn with_live<T>(player: PlayerId, f: impl FnOnce(&mut Live) -> T) -> T {
        f(lock(&LIVE).get_mut(&player).expect("the player is open"))
    }

    #[test]
    fn stale_loader_events_are_ignored() {
        set_session(907, 7);
        handle_event(907, 6, LoaderEvent::LiveEdge { pdt_ms: 1 });
        assert_eq!(with_live(907, |l| l.live_edge_ms), None);
        handle_event(907, 7, LoaderEvent::Segment(segment(1, 10_000, 100.0)));
        handle_event(907, 7, LoaderEvent::Segment(segment(2, 12_000, 102.0)));
        assert_eq!(with_live(907, |l| l.timeline.wall_ms_at(101.0)), Some(11_000));
        // A discontinuity starts the timeline over.
        handle_event(907, 7, LoaderEvent::Segment(segment(3, 14_000, 5.0)));
        assert_eq!(with_live(907, |l| l.timeline.wall_ms_at(101.0)), None);
        assert_eq!(with_live(907, |l| l.timeline.wall_ms_at(6.0)), Some(15_000));
        lock(&LIVE).remove(&907);
    }

    #[test]
    fn loader_events_reach_only_their_player() {
        set_session(908, 8);
        set_session(909, 9);
        handle_event(908, 8, LoaderEvent::Variant(2));
        assert_eq!(with_live(908, |l| l.variant), Some(2));
        assert_eq!(with_live(909, |l| l.variant), None);
        lock(&LIVE).remove(&908);
        handle_event(908, 8, LoaderEvent::Variant(1));
        assert!(!lock(&LIVE).contains_key(&908), "an event does not reopen its player");
        lock(&LIVE).remove(&909);
    }

    #[test]
    fn a_player_without_a_session_reports_no_state() {
        let mut live = Live::default();
        assert!(live.payload(1, &MpvState::default(), Instant::now()).is_none());
        live.reset(5);
        let payload = live.payload(1, &MpvState::default(), Instant::now());
        assert_eq!(payload.expect("due").player, 1);
    }

    #[test]
    fn a_reused_core_does_not_report_the_last_players_file() {
        set_session(910, 10);
        with_live(910, |l| l.others_file = true);
        let old = MpvState {
            paused: Some(false),
            volume: Some(40.0),
            time_pos: Some(812.4),
            demuxer_cache_duration: Some(12.0),
            width: Some(1920),
            eof_reached: Some(true),
            ..MpvState::default()
        };
        let now = Instant::now();
        let payload = with_live(910, |l| l.payload(910, &old, now)).expect("due");
        assert_eq!(payload.state, MpvState { paused: Some(false), volume: Some(40.0), ..MpvState::default() });
        assert_eq!((payload.wall_ms, payload.buffer_ahead_s), (None, None));
        // A seek before that starts another session; the core is still the other player's.
        set_session(910, 11);
        assert!(with_live(910, |l| l.others_file));
        // Its own stream has been found: what mpv reports from here on is this player's.
        handle_event(910, 11, LoaderEvent::Variant(0));
        let payload = with_live(910, |l| l.payload(910, &old, now)).expect("due");
        assert_eq!(payload.state.time_pos, Some(812.4));
        lock(&LIVE).remove(&910);
    }

    #[test]
    fn sound_sent_before_the_open_is_kept_per_player() {
        set(911, None, Some(30.0), Some(true), None).unwrap();
        set(912, None, Some(80.0), None, None).unwrap();
        set(911, None, None, Some(false), None).unwrap();
        let sound = |player| lock(&SOUND).get(&player).cloned();
        assert_eq!(sound(911), Some(Sound { volume: 30.0, ..Sound::default() }));
        assert_eq!(sound(912), Some(Sound { volume: 80.0, ..Sound::default() }));
        close(911).unwrap();
        assert_eq!(sound(911), None);
        assert!(sound(912).is_some(), "closing a player leaves the others");
        close(912).unwrap();
    }

    #[test]
    fn a_closed_players_settings_and_events_do_not_reach_the_next_one() {
        if super::super::ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        static SENT: Mutex<Vec<(String, serde_json::Value)>> = Mutex::new(Vec::new());
        let _ = EMIT.set(Box::new(|event, payload| lock(&SENT).push((event.into(), payload))));
        let paused_states = |player: PlayerId| {
            lock(&SENT)
                .iter()
                .filter(|(e, p)| e == STATE && p["player"] == player && p["paused"] == true)
                .count()
        };
        let wait_for = |what: &dyn Fn() -> bool| {
            let deadline = Instant::now() + Duration::from_secs(5);
            while !what() {
                assert!(Instant::now() < deadline, "timed out");
                std::thread::sleep(Duration::from_millis(5));
            }
        };
        let mut options = super::super::mpv::mpv_options(crate::browser::VideoDecode::Software);
        options.retain(|(k, _)| *k != "vo");
        options.extend([("vo", "null"), ("ao", "null")]);
        let core = MpvSession::with_options(&options).expect("mpv session");

        set_session(913, 13);
        attach(&core, 913);
        for (name, value) in [("volume", "30"), ("mute", "yes"), ("speed", "2"), ("pause", "yes"), ("af", "lavfi=[volume=-3dB]")] {
            core.set(name, value).unwrap();
        }
        wait_for(&|| paused_states(913) > 0);

        // 913 closes, 914 takes its core.
        lock(&LIVE).remove(&913);
        attach(&core, 914);
        prepare(&core, &Sound::default()).unwrap();
        let get = |name| core.get(name).unwrap_or_default();
        assert_eq!(get("volume").parse::<f64>().unwrap(), 100.0);
        assert_eq!(get("speed").parse::<f64>().unwrap(), 1.0);
        assert_eq!((get("mute").as_str(), get("pause").as_str(), get("af").as_str()), ("no", "no", ""));

        set_session(914, 14);
        let before = paused_states(913);
        core.set("pause", "yes").unwrap();
        wait_for(&|| paused_states(914) > 0);
        assert_eq!(paused_states(913), before);
        lock(&LIVE).remove(&914);
    }
}

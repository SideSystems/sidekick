//! The native player's controller (Linux): loader sessions, the PTS→wall-clock timeline, and the
//! `native-player://…` events. The Tauri commands in `commands.rs` call into it.
//!
//! Players have IDs, chosen by the page; [`Players`] says which core each one has, and every event names its player.
//! Several play at once, each in a core and on a view of its own (see `surface.rs`).
//! Each open, seek and go-live starts a new loader session (`sidekick-hls://<id>`); events from an
//! older session, or for a player that is not open, are dropped.
//! Finite media (`open_file`) has no loader: mpv opens it itself (see `file_source.rs`). Each load has a session ID of
//! its own all the same; a seek is mpv's.
//!
//! Threading: whatever opens or closes a player, and `set_rect`, runs on the GTK main thread (the
//! cores and their render contexts are created and destroyed there; the rect must apply before the next frame), and so
//! does whatever loads a file into mpv. The rest only call mpv's thread-safe client API and the
//! loader. mpv's callbacks (its event thread) and the loader's event task (Tauri's async runtime)
//! share [`Live`] behind a mutex;
//! commands take `PLAYBACK` before `LIVE`, the others take `LIVE` alone. `PLAYERS` and `SOUND` are
//! only held for a lookup or a change, never while taking another lock, calling mpv or GTK, or making or destroying a core.
//! URLs are never logged: they are signed.

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use reqwest::Url;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver};

use super::file_source::{self, FileNews, FileWatch};
use super::hls::abr::Preference;
use super::hls::loader::{self, LoaderConfig, LoaderEvent, LoaderHandle, StartAt};
use super::hls::playlist::Variant;
use super::hls::timeline::{SegmentInfo, Timeline};
use super::mpv::{MpvSession, MpvState};
use super::players::{PlayerId, Players};
use super::surface::rect::{picture_aspect, CssRect, Fit};
use super::{protocol, surface};

pub const STATE: &str = "native-player://state";
pub const QUALITIES: &str = "native-player://qualities";
pub const NEEDS_NEW_SOURCE: &str = "native-player://needs-new-source";
pub const ENDED: &str = "native-player://ended";
/// Finite media could not be opened or played.
pub const FAILED: &str = "native-player://failed";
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
    seeking: Option<bool>,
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
            seeking: s.seeking,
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

/// What the event paths share of one player: its current session and what that reported.
#[derive(Default)]
struct Live {
    /// The current session, a loader's or a file's; 0 when nothing plays.
    id: u64,
    /// mpv may still report another file: the last one of the player that had the core before, or the one this file
    /// replaces. Until this player's stream is found, or mpv has opened its file.
    others_file: bool,
    /// Set while the player has finite media.
    file: Option<FileWatch>,
    timeline: Timeline,
    last_segment: Option<SegmentInfo>,
    live_edge_ms: Option<i64>,
    variant: Option<usize>,
    /// The picture's width / height, as the surface was last told.
    aspect: Option<f64>,
    throttle: Throttle,
}

impl Live {
    fn reset(&mut self, id: u64) {
        *self = Live {
            id,
            others_file: self.others_file,
            aspect: self.aspect,
            ..Live::default()
        };
    }

    /// Whether `state` has another picture size than the surface knows; keeps it.
    fn aspect_changed(&mut self, state: &MpvState) -> bool {
        let aspect = picture_aspect(state.width, state.height);
        std::mem::replace(&mut self.aspect, aspect) != aspect
    }

    /// What `state` means for the file, if a file plays and `state` is about it.
    fn file_news(&mut self, state: &MpvState, now: Instant) -> Option<FileNews> {
        if self.id == 0 || self.others_file {
            return None;
        }
        self.file.as_mut()?.observe(state, now)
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

/// What a player is told when mpv can't open or play its file.
fn file_failed(player: PlayerId, id: u64) {
    let current = lock(&LIVE).get(&player).is_some_and(|live| live.id == id && live.file.is_some());
    // A live stream's loader reports its own errors.
    if current {
        emit(FAILED, Whose { player });
    }
}

/// mpv has opened the file of session `id`: from here on it reports that one's state.
fn file_loaded(player: PlayerId, id: u64) {
    {
        let mut all = lock(&LIVE);
        let Some(live) = all.get_mut(&player).filter(|live| live.id == id) else {
            return;
        };
        let Some(file) = live.file.as_mut() else { return };
        file.expect_buffering(Instant::now());
        live.others_file = false;
    }
    refresh_state(player);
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

enum Playback {
    Live(LivePlayback),
    File(FilePlayback),
}

struct LivePlayback {
    id: u64,
    loader: LoaderHandle,
    source: Source,
}

/// Finite media.
struct FilePlayback {
    /// The session: another one with every load.
    id: u64,
    url: Url,
    /// `None` until they are known; then empty when `url` is a media playlist itself.
    variants: Option<Vec<Variant>>,
    /// The variant that plays, as an index into `variants`.
    level: Option<usize>,
    preference: Option<u32>,
    /// Automatic quality takes no variant before this one: those stalled.
    cap: Option<usize>,
    /// The second last asked for, by the open or a seek.
    start_s: f64,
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

/// The open players' cores and the spare. The surface owns the cores (it frees their render contexts first).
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
    core.on_loaded(Box::new(move |id| file_loaded(player, id)));
    core.on_failed(Box::new(move |id| file_failed(player, id)));
    core.on_state(Box::new(move |state| on_state(player, state)));
}

/// The surface made a core: it waits for the next player.
pub fn add_spare(core: Arc<MpvSession>) {
    // Never a second one: the surface makes a core only when it has none. It keeps its own handle, so nothing is lost.
    let _ = lock(&PLAYERS).add_spare(core);
}

fn on_state(player: PlayerId, state: &MpvState) {
    let now = Instant::now();
    let (payload, news, id, resized) = {
        let mut all = lock(&LIVE);
        let Some(live) = all.get_mut(&player) else { return };
        (live.payload(player, state, now), live.file_news(state, now), live.id, live.aspect_changed(state))
    };
    if resized {
        surface::on_main_later(move || {
            // The newest one, whichever thread's change gets there first.
            let aspect = lock(&LIVE).get(&player).and_then(|live| live.aspect);
            surface::set_picture_aspect(player, aspect);
        });
    }
    if let Some(payload) = payload {
        emit(STATE, payload);
    }
    match news {
        Some(FileNews::Ended) => emit(ENDED, Whose { player }),
        // Not here: this is mpv's event thread, which the main thread may be waiting for.
        Some(FileNews::TooSlow) => surface::on_main_later(move || step_down(player, id)),
        None => {}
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
    if let Err(e) = core.load(&protocol::uri(id), id) {
        loader.stop();
        protocol::close_session(id);
        set_session(player, 0);
        return Err(e);
    }
    playbacks.insert(player, Playback::Live(LivePlayback { id, loader, source }));
    Ok(())
}

/// A new session for `player`'s file, to be loaded in variant `level`. mpv has the last file, or this one in another
/// variant, until it has opened it.
fn file_session(player: PlayerId, level: Option<usize>) -> u64 {
    let id = NEXT_ID.fetch_add(1, Ordering::SeqCst);
    let now = Instant::now();
    let mut all = lock(&LIVE);
    let live = all.entry(player).or_default();
    let mut file = live.file.take().unwrap_or_else(|| FileWatch::new(now));
    file.reloaded(now);
    live.reset(id);
    live.file = Some(file);
    live.others_file = true;
    live.variant = level;
    id
}

/// Whether mpv has yet to open `player`'s file.
fn file_is_opening(player: PlayerId) -> bool {
    lock(&LIVE).get(&player).is_some_and(|live| live.others_file)
}

/// Loads the variant `file` calls for, at the second and in the pause it is in. Main thread only.
fn load_file(core: &MpvSession, player: PlayerId, file: &mut FilePlayback) -> Result<(), String> {
    let is_on = |name| core.get(name).as_deref() == Some("yes");
    // While it opens or seeks, mpv is not where it was last told to be.
    let position = if file_is_opening(player) || is_on("seeking") { None } else { core.get("time-pos") };
    // Not `core.state()`, which may be a moment behind the page's last command.
    let state = MpvState {
        paused: Some(is_on("pause")),
        time_pos: position.and_then(|s| s.parse().ok()),
        ..MpvState::default()
    };
    let (start_s, paused) = file_source::reload_plan(&state, file.start_s);
    file.start_s = start_s;
    let variants = file.variants.as_deref().unwrap_or_default();
    file.level = file.pick();
    let url = file.level.map_or(&file.url, |level| &variants[level].uri);
    // The variants come from the playlist, on whatever host it names.
    let url = super::https_url(url.as_str()).ok_or("the variant is not https")?;
    for (name, value) in file_source::file_properties(start_s, file_source::ca_file()) {
        core.set(name, &value)?;
    }
    core.set("pause", flag(paused))?;
    file.id = file_session(player, file.level);
    core.load(url.as_str(), file.id)
}

impl FilePlayback {
    /// The variant to play; `None` when there are none to choose from.
    fn pick(&self) -> Option<usize> {
        let variants = self.variants.as_deref().filter(|v| !v.is_empty())?;
        Some(file_source::pick_variant(variants, self.preference, self.cap))
    }

    /// Automatic quality leaves out the variant that plays, and those above it. False when there is nothing below.
    fn step_down(&mut self) -> bool {
        let (None, Some(variants), Some(level)) = (self.preference, &self.variants, self.level) else {
            return false;
        };
        if level + 1 >= variants.len() {
            return false;
        }
        self.cap = Some(level + 1);
        true
    }
}

/// The playlist of session `id` has arrived, or not. Main thread only: the player can't change between the steps.
fn file_found(player: PlayerId, id: u64, found: Result<Vec<Variant>, String>) {
    // Closed, or opened again, during the request.
    if file_of(&mut lock(&PLAYBACK), player).is_none_or(|file| file.id != id) {
        return;
    }
    let loaded = found.and_then(|variants| {
        // Before the first state that names a variant.
        emit(QUALITIES, Qualities { player, qualities: qualities(&variants) });
        let core = playing_core(player)?;
        let mut playbacks = lock(&PLAYBACK);
        let file = file_of(&mut playbacks, player).ok_or("the recording was closed")?;
        file.variants = Some(variants);
        load_file(&core, player, file)
    });
    report_file(player, loaded);
}

/// The variant that plays in session `id` stalls too often. Main thread only.
fn step_down(player: PlayerId, id: u64) {
    let loaded = {
        let mut playbacks = lock(&PLAYBACK);
        let Some(file) = file_of(&mut playbacks, player).filter(|file| file.id == id) else {
            return;
        };
        if !file.step_down() {
            return;
        }
        log::info!("native player: the recording stalls; variant {:?} instead of {:?}", file.cap, file.level);
        playing_core(player).and_then(|core| load_file(&core, player, file))
    };
    report_file(player, loaded);
}

/// Tells the page when a load it did not wait for failed.
fn report_file(player: PlayerId, loaded: Result<(), String>) {
    if let Err(e) = loaded {
        log::warn!("native player: could not open the recording: {e}");
        emit(FAILED, Whose { player });
    }
}

fn file_of(playbacks: &mut Playbacks, player: PlayerId) -> Option<&mut FilePlayback> {
    match playbacks.get_mut(&player)? {
        Playback::File(file) => Some(file),
        Playback::Live(_) => None,
    }
}

/// `player`'s session is `id` now (0: none), with nothing reported yet.
fn set_session(player: PlayerId, id: u64) {
    lock(&LIVE).entry(player).or_default().reset(id);
}

/// Stops `player`'s session, if any. A loader is always stopped: mpv may not close a stream it opened just
/// before being told to load another.
fn stop(playbacks: &mut Playbacks, player: PlayerId) {
    let old = playbacks.remove(&player);
    if let Some(Playback::Live(old)) = &old {
        old.loader.stop();
        protocol::close_session(old.id);
    }
    if let Some(live) = lock(&LIVE).get_mut(&player) {
        live.reset(0);
        // Its time and length mean nothing to whatever comes next.
        live.others_file |= matches!(old, Some(Playback::File(_)));
    }
}

/// Stops every player without touching mpv: the surface is about to destroy the cores.
pub fn teardown() {
    let mut playbacks = lock(&PLAYBACK);
    for player in playbacks.keys().copied().collect::<Vec<_>>() {
        stop(&mut playbacks, player);
    }
    lock(&LIVE).clear();
    drop(playbacks);
    lock(&PLAYERS).clear();
}

/// Closes `player` in the backend: its loader and mpv stop and its core becomes the spare, or is destroyed when there is
/// one. What the page told about it (sound, rect) stays. Nothing happens when it is not open. Main thread only.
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
    let left_over = lock(&PLAYERS).release(player);
    // The surface frees its render context first, so it destroys it too.
    surface::retire(player, left_over.is_none());
    stopped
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

/// The core for `player` to open in: its own, or a spare one that is drawn at its rect from now on. Main thread only.
fn core_for(player: PlayerId) -> Result<Arc<MpvSession>, String> {
    lock(&PLAYERS).admit(player)?;
    // Before anything can fail: a fatal error goes to the players in `LIVE`.
    lock(&LIVE).entry(player).or_default();
    if let Some(core) = core_of(player) {
        return Ok(core);
    }
    // Before `PLAYERS` is locked: a new core becomes its spare.
    surface::ensure_core()?;
    let core = lock(&PLAYERS).take(player, || Err("the native player is not ready".into()))?;
    surface::draw(player);
    if let Some(live) = lock(&LIVE).get_mut(&player) {
        live.others_file = true;
    }
    attach(&core, player);
    Ok(core)
}

/// What an open sets besides `af`. All of these outlive a file in mpv, and a reused core has the last player's.
fn open_properties(sound: &Sound, rate: f64) -> [(&'static str, String); 4] {
    [
        ("pause", flag(false).into()),
        ("speed", rate.to_string()),
        ("volume", sound.volume.to_string()),
        ("mute", flag(sound.muted).into()),
    ]
}

fn prepare(core: &MpvSession, sound: &Sound, rate: f64, fit: Fit) -> Result<(), String> {
    for (name, value) in open_properties(sound, rate) {
        core.set(name, &value)?;
    }
    set_fit(core, fit)?;
    if let Err(e) = core.set("af", &sound.af) {
        // A missing ffmpeg filter must not stop the stream: it plays without the enhancer.
        log::warn!("native player: could not set the sound enhancer: {e}");
    }
    Ok(())
}

fn set_fit(core: &MpvSession, fit: Fit) -> Result<(), String> {
    let (keepaspect, panscan) = match fit {
        Fit::Fit => ("yes", "0"),
        Fit::Zoom => ("yes", "1"),
        Fit::Fill => ("no", "0"),
    };
    core.set("keepaspect", keepaspect)?;
    core.set("panscan", panscan)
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
        let sound = lock(&SOUND).get(&player).cloned().unwrap_or_default();
        // A new channel starts playing at normal speed.
        prepare(&core, &sound, 1.0, surface::fit(player))?;
        for (name, value) in file_source::live_properties() {
            core.set(name, &value)?;
        }
        start(&core, &mut lock(&PLAYBACK), player, source, StartAt::LiveEdge)
    })?
}

pub fn open_file(
    player: PlayerId,
    url: String,
    start_s: f64,
    preference: Option<u32>,
    volume: f64,
    muted: bool,
    rate: f64,
) -> Result<(), String> {
    let url = file_source::allowed_file_url(&url).ok_or("invalid recording URL")?;
    let start_s = second(start_s)?;
    check_volume(volume)?;
    check_rate(rate)?;
    surface::on_main(move || {
        let core = core_for(player).inspect_err(|_| {
            lock(&LIVE).remove(&player);
        })?;
        let sound = {
            let mut sounds = lock(&SOUND);
            let sound = sounds.entry(player).or_default();
            sound.volume = volume;
            sound.muted = muted;
            sound.clone()
        };
        let mut playbacks = lock(&PLAYBACK);
        stop(&mut playbacks, player);
        // What played must not go on during the request.
        core.command(&["stop"])?;
        // Pause and rate may still change while the playlist is on its way.
        prepare(&core, &sound, rate, surface::fit(player))?;
        let file = FilePlayback {
            id: file_session(player, None),
            url: url.clone(),
            variants: None,
            level: None,
            preference,
            cap: None,
            start_s,
        };
        let id = file.id;
        playbacks.insert(player, Playback::File(file));
        tauri::async_runtime::spawn(async move {
            let found = file_source::fetch_variants(&url).await;
            surface::on_main_later(move || file_found(player, id, found));
        });
        Ok(())
    })?
}

/// Seeks finite media; a live stream has `seek_wall`.
pub fn seek(player: PlayerId, seconds: f64) -> Result<(), String> {
    let seconds = second(seconds)?;
    let mut playbacks = lock(&PLAYBACK);
    let file = file_of(&mut playbacks, player).ok_or("no recording is playing")?;
    file.start_s = seconds;
    if file.variants.is_none() {
        // It opens there.
        return Ok(());
    }
    let core = playing_core(player)?;
    if file_is_opening(player) {
        // mpv can't seek yet: it opens the file again, there.
        return load_file(&core, player, file);
    }
    if let Some(watch) = lock(&LIVE).get_mut(&player).and_then(|live| live.file.as_mut()) {
        watch.expect_buffering(Instant::now());
    }
    core.command(&["seek", &seconds.to_string(), "absolute"])
}

/// A second of a recording; before its start is its start.
fn second(seconds: f64) -> Result<f64, String> {
    if seconds.is_finite() {
        Ok(seconds.max(0.0))
    } else {
        Err("not a second".into())
    }
}

fn check_volume(volume: f64) -> Result<(), String> {
    if (0.0..=100.0).contains(&volume) {
        Ok(())
    } else {
        Err("volume must be between 0 and 100".into())
    }
}

fn check_rate(rate: f64) -> Result<(), String> {
    if (0.01..=100.0).contains(&rate) {
        Ok(())
    } else {
        Err("rate must be between 0.01 and 100".into())
    }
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
    fit: Option<Fit>,
) -> Result<(), String> {
    volume.map_or(Ok(()), check_volume)?;
    rate.map_or(Ok(()), check_rate)?;
    if volume.is_some() || muted.is_some() {
        let mut sounds = lock(&SOUND);
        let sound = sounds.entry(player).or_default();
        sound.volume = volume.unwrap_or(sound.volume);
        sound.muted = muted.unwrap_or(sound.muted);
    }
    if let Some(fit) = fit {
        // No surface: nothing is ever drawn.
        let _ = surface::on_main(move || surface::set_fit(player, fit));
    }
    // Before the open there is no core: it applies the stored sound and fit, and starts unpaused at normal speed anyway.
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
    if let Some(fit) = fit {
        set_fit(&core, fit)?;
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
    match playbacks.get_mut(&player).ok_or("nothing is playing")? {
        Playback::Live(live) => {
            live.source.preference = preference;
            live.source.audio_only = audio_only;
            live.loader
                .set_preference(self::preference(preference), audio_only);
            Ok(())
        }
        // Recordings have no audio-only mode.
        Playback::File(file) => {
            file.preference = preference;
            // Nothing to reload while the variants are on their way, or when it is the one that plays.
            if file.pick() == file.level {
                return Ok(());
            }
            load_file(&*playing_core(player)?, player, file)
        }
    }
}

fn restart(player: PlayerId, at: StartAt) -> Result<(), String> {
    let core = playing_core(player)?;
    let mut playbacks = lock(&PLAYBACK);
    let Some(Playback::Live(live)) = playbacks.get(&player) else {
        return Err("no live stream is playing".into());
    };
    let source = live.source.clone();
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
    if let Some(Playback::Live(live)) = lock(&PLAYBACK).get_mut(&player) {
        live.source.recording_url = url;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_player::surface::rect::CssClip;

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
        state.seeking = Some(true);
        assert!(
            throttle.due(&state, t0 + Duration::from_millis(145)),
            "a seek goes out at once"
        );
        state.time_pos = Some(1.2);
        assert!(!throttle.due(&state, t0 + Duration::from_millis(300)));
        assert!(
            throttle.due(&state, t0 + Duration::from_millis(395)),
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
                z: 0,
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
        set(911, None, Some(30.0), Some(true), None, None).unwrap();
        set(912, None, Some(80.0), None, None, None).unwrap();
        set(911, None, None, Some(false), None, Some(Fit::Zoom)).unwrap();
        let sound = |player| lock(&SOUND).get(&player).cloned();
        assert_eq!(sound(911), Some(Sound { volume: 30.0, ..Sound::default() }));
        assert_eq!(sound(912), Some(Sound { volume: 80.0, ..Sound::default() }));
        close(911).unwrap();
        assert_eq!(sound(911), None);
        assert!(sound(912).is_some(), "closing a player leaves the others");
        close(912).unwrap();
    }

    /// The events of the tests that use a real core.
    static SENT: Mutex<Vec<(String, serde_json::Value)>> = Mutex::new(Vec::new());

    fn record_events() {
        let _ = EMIT.set(Box::new(|event, payload| lock(&SENT).push((event.into(), payload))));
    }

    fn sent(player: PlayerId, event: &str) -> Vec<serde_json::Value> {
        let all = lock(&SENT);
        all.iter().filter(|(e, p)| e == event && p["player"] == player).map(|(_, p)| p.clone()).collect()
    }

    fn wait_for(seconds: u64, what: &dyn Fn() -> bool) {
        let deadline = Instant::now() + Duration::from_secs(seconds);
        while !what() {
            assert!(Instant::now() < deadline, "timed out");
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    /// A real core without outputs.
    fn silent_core() -> Arc<MpvSession> {
        let mut options = super::super::mpv::mpv_options(crate::browser::VideoDecode::Software);
        options.retain(|(k, _)| *k != "vo");
        options.extend([("vo", "null"), ("ao", "null")]);
        Arc::new(MpvSession::with_options(&options).expect("mpv session"))
    }

    fn file_playback(url: &str, variants: Option<Vec<Variant>>) -> FilePlayback {
        FilePlayback {
            id: 0,
            url: Url::parse(url).unwrap(),
            variants,
            level: None,
            preference: None,
            cap: None,
            start_s: 0.0,
        }
    }

    #[test]
    fn stepping_down_leaves_out_the_variant_that_stalls() {
        let list = vec![variant(1080, 60.0), variant(720, 60.0), variant(480, 30.0)];
        let mut file = file_playback("https://example.com/m.m3u8", Some(list));
        assert!(!file.step_down(), "nothing plays yet");
        for level in [1, 2] {
            file.level = file.pick();
            assert!(file.step_down());
            assert_eq!(file.pick(), Some(level));
        }
        file.level = file.pick();
        assert!(!file.step_down(), "nothing below");
        // The viewer's own choice stays.
        file.preference = Some(1080);
        file.level = file.pick();
        assert_eq!(file.level, Some(0));
        assert!(!file.step_down());
    }

    #[test]
    fn requests_before_the_playlist_arrives_are_kept_and_a_closed_player_drops_it() {
        let id = file_session(915, None);
        let file = FilePlayback { id, ..file_playback("https://example.com/m.m3u8", None) };
        lock(&PLAYBACK).insert(915, Playback::File(file));
        seek(915, 61.5).unwrap();
        set_quality(915, Some(720), None).unwrap();
        {
            let mut playbacks = lock(&PLAYBACK);
            let file = file_of(&mut playbacks, 915).unwrap();
            assert_eq!((file.start_s, file.preference, file.id), (61.5, Some(720), id));
        }
        assert!(seek_wall(915, 1).is_err() && go_live(915).is_err());
        // An older request's playlist, then this one's after the close.
        file_found(915, id - 1, Ok(vec![variant(720, 60.0)]));
        assert!(file_of(&mut lock(&PLAYBACK), 915).unwrap().variants.is_none());
        stop_player(915).unwrap();
        file_found(915, id, Ok(vec![variant(720, 60.0)]));
        assert!(!lock(&PLAYBACK).contains_key(&915) && !lock(&LIVE).contains_key(&915));
        assert!(seek(915, 1.0).is_err());
    }

    /// A silent WAV file of `seconds`.
    fn wav(name: &str, seconds: u32) -> std::path::PathBuf {
        let rate = 8000u32;
        let len = rate * seconds;
        let mut data = b"RIFF".to_vec();
        data.extend((36 + len).to_le_bytes());
        data.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
        data.extend(rate.to_le_bytes());
        data.extend(rate.to_le_bytes());
        data.extend(b"\x01\0\x08\0data");
        data.extend(len.to_le_bytes());
        data.resize(data.len() + len as usize, 0x80);
        let path = std::env::temp_dir().join(format!("sidekick-{}-{name}.wav", std::process::id()));
        std::fs::write(&path, data).unwrap();
        path
    }

    #[test]
    fn a_file_ends_once_and_the_next_one_does_not_report_its_time() {
        if super::super::ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        record_events();
        let core = silent_core();
        attach(&core, 916);
        let (first, second) = (wav("first", 2), wav("second", 50));
        core.set("start", "1.5").unwrap();
        core.load(first.to_str().unwrap(), file_session(916, None)).unwrap();
        wait_for(5, &|| !sent(916, ENDED).is_empty());
        assert_eq!(sent(916, STATE).last().unwrap()["eofReached"], true);

        let before = sent(916, STATE).len();
        core.set("start", "20").unwrap();
        core.set("pause", "no").unwrap();
        core.load(second.to_str().unwrap(), file_session(916, None)).unwrap();
        let new_states = || sent(916, STATE).split_off(before);
        wait_for(5, &|| new_states().iter().any(|s| s["timePos"].as_f64().is_some_and(|t| t > 20.2)));
        for state in new_states() {
            assert!(state["duration"].is_null() || state["duration"] == 50.0, "{state}");
            assert!(state["timePos"].as_f64().is_none_or(|t| t >= 19.9), "{state}");
            assert_ne!(state["eofReached"], true, "{state}");
        }
        assert_eq!(sent(916, ENDED).len(), 1);
        assert_eq!(sent(916, FAILED).len(), 0);

        // A file that can't be opened; an older one's failure is not this one's.
        let missing = first.with_extension("missing");
        core.load(missing.to_str().unwrap(), 1).unwrap();
        core.load(second.to_str().unwrap(), file_session(916, None)).unwrap();
        wait_for(5, &|| !file_is_opening(916));
        assert_eq!(sent(916, FAILED).len(), 0);
        core.load(missing.to_str().unwrap(), file_session(916, None)).unwrap();
        wait_for(5, &|| !sent(916, FAILED).is_empty());
        // For a live stream it means nothing here.
        set_session(916, 1);
        file_failed(916, 1);
        assert_eq!(sent(916, FAILED).len(), 1);
        core.shutdown();
        lock(&LIVE).remove(&916);
        for path in [first, second] {
            std::fs::remove_file(path).ok();
        }
    }

    #[test]
    fn a_live_stream_gets_the_core_as_it_was_before_the_file() {
        if super::super::ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        let core = silent_core();
        let live = file_source::live_properties();
        // mpv's own default for tls-verify depends on its version.
        let values = || -> Vec<_> {
            live.iter().filter(|(name, _)| *name != "tls-verify").map(|(name, _)| (*name, core.get(name))).collect()
        };
        let fresh = values();
        for (name, value) in file_source::file_properties(20.0, Some("/etc/ssl/ca-bundle.pem")) {
            core.set(name, &value).unwrap();
        }
        assert!(values().iter().zip(&fresh).all(|(file, fresh)| file != fresh), "{:?}", values());
        for (name, value) in &live {
            core.set(name, value).unwrap();
        }
        assert_eq!(values(), fresh);
    }

    #[test]
    fn a_playlist_that_cannot_be_read_fails() {
        if super::super::ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        record_events();
        let core = silent_core();
        attach(&core, 918);
        // Its segments are not https, so lavf gives up; mpv's own playlist reader would then play them one by one.
        let path = std::env::temp_dir().join(format!("sidekick-{}.m3u8", std::process::id()));
        let segments = "#EXTINF:2,\nmissing-1.ts\n#EXTINF:2,\nmissing-2.ts\n";
        std::fs::write(&path, format!("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n{segments}#EXT-X-ENDLIST\n")).unwrap();
        for (name, value) in file_source::file_properties(0.0, None) {
            core.set(name, &value).unwrap();
        }
        core.load(path.to_str().unwrap(), file_session(918, None)).unwrap();
        wait_for(5, &|| sent(918, FAILED).len() == 1);
        assert_eq!(core.get("playlist/count").as_deref(), Some("1"), "mpv took the segments for files");

        // Should mpv read it as a list of files after all, that is a failure too.
        core.set("demuxer", "").unwrap();
        core.load(path.to_str().unwrap(), file_session(918, None)).unwrap();
        wait_for(5, &|| sent(918, FAILED).len() == 2);
        core.shutdown();
        lock(&LIVE).remove(&918);
        std::fs::remove_file(path).ok();
    }

    /// `keepaspect` and `panscan`.
    fn picture_size(core: &MpvSession) -> (String, f64) {
        (core.get("keepaspect").unwrap(), core.get("panscan").unwrap().parse().unwrap())
    }

    #[test]
    fn mpv_takes_every_fit_while_it_runs() {
        if super::super::ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        let core = silent_core();
        for (fit, keepaspect, panscan) in [(Fit::Zoom, "yes", 1.0), (Fit::Fill, "no", 0.0), (Fit::Fit, "yes", 0.0)] {
            set_fit(&core, fit).unwrap();
            assert_eq!(picture_size(&core), (keepaspect.to_string(), panscan), "{fit:?}");
        }
    }

    #[test]
    fn a_new_picture_size_is_told_once_and_survives_a_new_session() {
        let mut live = Live::default();
        let wide = MpvState { width: Some(1920), height: Some(1080), ..MpvState::default() };
        assert!(!live.aspect_changed(&MpvState::default()));
        assert!(live.aspect_changed(&wide) && !live.aspect_changed(&wide));
        // The surface still has it.
        live.reset(5);
        assert!(!live.aspect_changed(&wide));
        assert!(live.aspect_changed(&MpvState::default()));
        assert_eq!(live.aspect, None);
    }

    #[test]
    fn zero_is_refused_before_anything_is_kept() {
        assert_eq!(core_for(0).err().as_deref(), Some("0 is not a player ID"));
        assert!(!lock(&LIVE).contains_key(&0));
    }

    /// Without a surface: only the registry and mpv.
    #[test]
    fn a_stopped_players_core_is_silent_and_goes_to_the_next_player() {
        if super::super::ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        record_events();
        let file = wav("handover", 30);
        let (first, second) = (silent_core(), silent_core());
        for (player, core) in [(921, &first), (922, &second)] {
            lock(&PLAYERS).take(player, || Ok(core.clone())).unwrap();
            attach(core, player);
            core.load(file.to_str().unwrap(), file_session(player, None)).unwrap();
        }
        let playing = |player| sent(player, STATE).last().is_some_and(|s| s["timePos"].as_f64().is_some_and(|t| t > 0.0));
        // Both at once.
        wait_for(5, &|| playing(921) && playing(922));

        stop_player(921).unwrap();
        assert!(!lock(&LIVE).contains_key(&921) && core_of(921).is_none());
        wait_for(5, &|| first.get("idle-active").as_deref() == Some("yes"));
        let before = sent(922, STATE).len();
        wait_for(5, &|| sent(922, STATE).len() > before);
        let told = sent(921, STATE).len();
        first.set("volume", "12").unwrap();
        let next = lock(&PLAYERS).take(923, || Err("must reuse the core".into())).unwrap();
        assert!(Arc::ptr_eq(&next, &first));
        assert_eq!(sent(921, STATE).len(), told, "a stopped player hears nothing");

        // 922's becomes the spare; 923's is one too many and is let go of.
        stop_player(922).unwrap();
        drop(next);
        stop_player(923).unwrap();
        assert!(lock(&PLAYERS).ids().is_empty());
        assert_eq!((Arc::strong_count(&first), Arc::strong_count(&second)), (1, 2));
        lock(&PLAYERS).clear();
        std::fs::remove_file(file).ok();
    }

    #[test]
    #[ignore = "needs a system libmpv, the network and a signed address in SIDEKICK_TEST_RECORDING"]
    fn opens_a_real_recording() {
        let raw = std::env::var("SIDEKICK_TEST_RECORDING").expect("SIDEKICK_TEST_RECORDING");
        let url = file_source::allowed_file_url(&raw).expect("a Kick recording");
        let variants = tauri::async_runtime::block_on(file_source::fetch_variants(&url)).expect("playlist");
        eprintln!("variants: {:?}", variants.iter().map(|v| &v.name).collect::<Vec<_>>());
        assert!(variants.len() > 1);
        let other = variants[1].height;

        record_events();
        let core = silent_core();
        lock(&PLAYERS).take(917, || Ok(core.clone())).unwrap();
        attach(&core, 917);
        // As a live stream before it leaves the core.
        for (name, value) in file_source::live_properties() {
            core.set(name, &value).unwrap();
        }
        let id = file_session(917, None);
        let file = FilePlayback { id, start_s: 3000.0, ..file_playback(&raw, None) };
        lock(&PLAYBACK).insert(917, Playback::File(file));
        let near = |at: f64| {
            sent(917, STATE).last().is_some_and(|s| {
                s["timePos"].as_f64().is_some_and(|t| t >= at - 10.0 && t < at + 20.0) && s["seeking"] == false
            })
        };
        let took = |what: &str, since: Instant| eprintln!("{what}: {:?}", since.elapsed());

        let t = Instant::now();
        file_found(917, id, Ok(variants));
        wait_for(15, &|| near(3000.0) && sent(917, STATE).last().unwrap()["duration"].as_f64().is_some_and(|d| d > 3000.0));
        took("open at 3000 s", t);

        let t = Instant::now();
        seek(917, 60.0).unwrap();
        wait_for(5, &|| near(60.0));
        took("seek to 60 s", t);

        // Another quality while paused: the same second, still paused.
        set(917, Some(true), None, None, None, None).unwrap();
        wait_for(5, &|| sent(917, STATE).last().unwrap()["paused"] == true);
        let at = core.get("time-pos").unwrap().parse::<f64>().unwrap();
        let t = Instant::now();
        set_quality(917, Some(other), None).unwrap();
        assert!(file_is_opening(917));
        wait_for(15, &|| !file_is_opening(917) && near(60.0));
        took("another quality", t);
        let last = sent(917, STATE).pop().unwrap();
        assert!((last["timePos"].as_f64().unwrap() - at).abs() < 0.5, "{at} -> {last}");
        assert_eq!((&last["paused"], &last["variant"]), (&true.into(), &1.into()));

        // Seeks while it opens: the last one counts.
        set_quality(917, None, None).unwrap();
        seek(917, 500.0).unwrap();
        seek(917, 1200.0).unwrap();
        wait_for(15, &|| !file_is_opening(917) && near(1200.0));
        assert_eq!(core.get("pause").as_deref(), Some("yes"));
        assert!(sent(917, FAILED).is_empty() && sent(917, ENDED).is_empty());

        stop_player(917).unwrap();
        lock(&PLAYERS).clear();
        core.shutdown();
    }

    #[test]
    fn a_closed_players_settings_and_events_do_not_reach_the_next_one() {
        if super::super::ffi::libmpv().is_none() {
            eprintln!("skipped: no system libmpv");
            return;
        }
        record_events();
        let paused_states = |player| sent(player, STATE).iter().filter(|p| p["paused"] == true).count();
        let wait_for = |what: &dyn Fn() -> bool| wait_for(5, what);
        let core = silent_core();

        set_session(913, 13);
        attach(&core, 913);
        for (name, value) in [("volume", "30"), ("mute", "yes"), ("speed", "2"), ("pause", "yes"), ("af", "lavfi=[volume=-3dB]")] {
            core.set(name, value).unwrap();
        }
        core.set("keepaspect", "no").unwrap();
        core.set("panscan", "1").unwrap();
        wait_for(&|| paused_states(913) > 0);

        // 913 closes, 914 takes its core.
        lock(&LIVE).remove(&913);
        attach(&core, 914);
        prepare(&core, &Sound::default(), 1.0, Fit::Fit).unwrap();
        let get = |name| core.get(name).unwrap_or_default();
        assert_eq!(get("volume").parse::<f64>().unwrap(), 100.0);
        assert_eq!(get("speed").parse::<f64>().unwrap(), 1.0);
        assert_eq!((get("mute").as_str(), get("pause").as_str(), get("af").as_str()), ("no", "no", ""));
        assert_eq!(picture_size(&core), ("yes".to_string(), 0.0));

        set_session(914, 14);
        let before = paused_states(913);
        core.set("pause", "yes").unwrap();
        wait_for(&|| paused_states(914) > 0);
        assert_eq!(paused_states(913), before);
        lock(&LIVE).remove(&914);
    }
}

//! Native HLS loader: fetches a live (or recorded) HLS stream and feeds its bytes, MPEG-TS or fragmented MP4, to mpv
//! through a [`ByteQueue`].
//!
//! Two halves: the pure [`Planner`] decides from playlist snapshots which segment comes next, and
//! a thin async shell ([`start`]) does the HTTP, the timing, quality switches and the events.
//!
//! Discontinuities need nothing here: every segment is reported as [`LoaderEvent::Segment`] with
//! its own PDT and first PTS, and the session's timeline resets itself from those.
//!
//! Logs carry sequence numbers, statuses and variant names only: playlist and segment URLs hold
//! signed tokens.

use std::sync::Arc;
use std::time::Duration;

use bytes::Bytes;
use reqwest::Url;
use tokio::sync::{mpsc::UnboundedSender, watch};
use tokio::time::{sleep, sleep_until, timeout, Instant};

use super::abr::{choose_variant, discount_encoder_wait, Preference, Throughput};
pub use super::planner::StartAt;
use super::fmp4;
use super::planner::{live_edge_ms, Planner, Source, Step};
use super::playlist::{
    parse_master, parse_media, refresh_delay, MediaPlaylist, PlaylistError, Segment, Variant,
};
use super::queue::ByteQueue;
use super::timeline::{first_pts_s, SegmentInfo};

/// How far behind the live edge playback starts (seconds of playlist, prefetch included).
const LIVE_OFFSET_S: f64 = 9.0;
const LOW_LATENCY_OFFSET_S: f64 = 4.5;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// No response or no body chunk for this long fails the request (there is no total timeout:
/// prefetch segments stream for as long as they last).
const STALL_TIMEOUT: Duration = Duration::from_secs(15);
/// Waits between retries; a failure after the last one needs a new source.
const BACKOFF: [Duration; 3] = [
    Duration::from_millis(500),
    Duration::from_secs(1),
    Duration::from_secs(2),
];
/// The queue holds about this many seconds of the current variant...
const QUEUE_SECONDS: u64 = 30;
/// ...but never less than this.
const MIN_QUEUE_BYTES: usize = 4 << 20;
/// Bytes from a segment's start searched for its first PTS before giving up.
const PTS_SCAN_BYTES: usize = 64 * 1024;
const MAX_PLAYLIST_BYTES: usize = 2 << 20;
const MAX_INIT_BYTES: usize = 1 << 20;
/// Auto starts at the best variant up to this height, until there is a throughput estimate.
const AUTO_START_HEIGHT: u32 = 720;
const MIN_RECORDING_REFRESH: Duration = Duration::from_secs(2);
/// Segments cut short in a row before the source counts as broken.
const MAX_CUT_SHORT: u32 = 3;
const TS_PACKET: usize = 188;

#[derive(Debug, Clone)]
pub struct LoaderConfig {
    pub master_url: Url,
    /// The ongoing broadcast's recording (master playlist), for DVR starts before the live window.
    pub recording_url: Option<Url>,
    pub low_latency: bool,
    pub preference: Preference,
    /// Audio-only mode: the lowest variant at least this tall.
    pub audio_only: Option<u32>,
    pub start: StartAt,
}

#[derive(Debug, Clone, PartialEq)]
pub enum LoaderEvent {
    /// The live master playlist's variants; `Variant` and `SegmentInfo::variant` index into it.
    Qualities(Vec<Variant>),
    Variant(usize),
    /// A segment whose bytes are going into the queue. Discontinuities are reported like any other
    /// segment; the session resets its timeline from the new PDT/PTS pair.
    Segment(SegmentInfo),
    /// Wall clock (ms) of the live playlist's end, prefetch included; after every live refresh.
    LiveEdge {
        pdt_ms: i64,
    },
    /// Whether the live playlist has an ad stitched in (Twitch): of the first playlist, then when it changes.
    Ad(bool),
    /// The broadcast is over (live playlist ended, or its master playlist is gone); the queue is
    /// closed after the last segment. A recording that runs out continues on live instead.
    Ended,
    /// The source stopped working (expired token, persistent errors); the queue is closed.
    NeedsNewSource,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Recovery {
    Retry,
    NeedsNewSource,
    Ended,
}

/// What a failed HTTP status on a media playlist or a segment calls for.
pub fn classify_status(status: u16) -> Recovery {
    match status {
        401 | 403 => Recovery::NeedsNewSource,
        // 404: a segment not published yet or already gone; 429/5xx: transient. Anything else
        // also gets retries, after which the source counts as broken anyway.
        _ => Recovery::Retry,
    }
}

/// Like [`classify_status`], for the master playlist: its 404 means the broadcast is over.
pub fn classify_master_status(status: u16) -> Recovery {
    match status {
        404 => Recovery::Ended,
        _ => classify_status(status),
    }
}

/// How a run of the loader ended.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Ended,
    NeedsNewSource,
    /// The queue was closed (stopped, or the reader went away): nothing to report.
    Closed,
    /// A media playlist kept answering 404: the broadcast may be over. Resolved by [`run`] into
    /// `Ended` or `NeedsNewSource` with one look at the master playlist.
    MediaGone,
}

/// After a media playlist's 404s: a master that is gone too (404) means the broadcast ended;
/// anything else (it loads, other errors) means the source needs renewing.
fn outcome_after_media_gone(master: Result<(), FetchError>) -> Outcome {
    match master {
        Err(e) if e.recovery(Kind::Master) == Recovery::Ended => Outcome::Ended,
        _ => Outcome::NeedsNewSource,
    }
}

impl From<Recovery> for Outcome {
    fn from(r: Recovery) -> Self {
        match r {
            Recovery::Ended => Outcome::Ended,
            // A Retry that escaped the retry loop has used up its retries.
            Recovery::Retry | Recovery::NeedsNewSource => Outcome::NeedsNewSource,
        }
    }
}

type Flow<T> = Result<T, Outcome>;

/// Where the loader's output goes.
#[derive(Clone)]
struct Sink {
    events: UnboundedSender<LoaderEvent>,
    queue: Arc<ByteQueue>,
}

impl Sink {
    fn emit(&self, e: LoaderEvent) {
        // A dropped receiver means the session is gone; stop() follows.
        let _ = self.events.send(e);
    }

    fn finish(&self, outcome: Outcome) {
        match outcome {
            Outcome::Ended => self.emit(LoaderEvent::Ended),
            // `run` resolves MediaGone; should one slip through, renewing the source is safe.
            Outcome::NeedsNewSource | Outcome::MediaGone => self.emit(LoaderEvent::NeedsNewSource),
            Outcome::Closed => {}
        }
        self.queue.close();
    }

    fn end(&self) {
        self.finish(Outcome::Ended);
    }
}

/// A running loader. Dropping it stops the loader too.
pub struct LoaderHandle {
    /// mpv's input: read with [`ByteQueue::read_blocking`] on the demuxer thread.
    pub queue: Arc<ByteQueue>,
    preference: watch::Sender<(Preference, Option<u32>)>,
    stop: watch::Sender<bool>,
}

impl LoaderHandle {
    /// Takes effect at the next segment.
    pub fn set_preference(&self, p: Preference, audio_only: Option<u32>) {
        self.preference.send_replace((p, audio_only));
    }

    /// Cancels the loader task and empties and closes the queue: `read_blocking` returns 0 at once.
    pub fn stop(&self) {
        self.stop.send_replace(true);
        self.queue.abort();
    }
}

/// The recording URL if it is on an allowed stream host. Otherwise (e.g. Kick's signed
/// `web.kick.com` manifest) DVR goes without it and starts at the live window's start; live
/// playback must not fail over it.
fn allowed_recording_url(url: Option<Url>) -> Option<Url> {
    let url = url?;
    match crate::kick::validate_playlist_url(url.as_str()) {
        Ok(_) => Some(url),
        Err(_) => {
            log::warn!("hls: recording URL is not on an allowed stream host; DVR without it");
            None
        }
    }
}

/// Follows redirects only to https (and at most 10 of them).
fn https_redirects() -> reqwest::redirect::Policy {
    reqwest::redirect::Policy::custom(|attempt| {
        if attempt.url().scheme() != "https" {
            attempt.error("redirect away from https")
        } else if attempt.previous().len() >= 10 {
            attempt.stop()
        } else {
            attempt.follow()
        }
    })
}

pub(in crate::native_player) static HLS_HTTP: std::sync::LazyLock<Result<reqwest::Client, String>> = std::sync::LazyLock::new(|| {
    reqwest::Client::builder()
        .user_agent(crate::kick::USER_AGENT)
        .connect_timeout(CONNECT_TIMEOUT)
        .redirect(https_redirects())
        .build()
        .map_err(|e| format!("HTTP client: {}", e.without_url()))
});

/// Starts loading on Tauri's async runtime. Fails only for a master URL outside the allowed
/// stream hosts (or if no HTTP client can be built); everything later is reported through
/// `events`. A recording URL that isn't allowed is dropped (see [`allowed_recording_url`]).
pub fn start(
    mut cfg: LoaderConfig,
    events: UnboundedSender<LoaderEvent>,
) -> Result<LoaderHandle, String> {
    crate::kick::validate_playlist_url(cfg.master_url.as_str()).map_err(|e| e.to_string())?;
    cfg.recording_url = allowed_recording_url(cfg.recording_url.take());
    let client = HLS_HTTP.as_ref().map_err(Clone::clone)?.clone();
    let queue = ByteQueue::new(MIN_QUEUE_BYTES);
    let (preference, prefs) = watch::channel((cfg.preference, cfg.audio_only));
    let (stop, mut stopped) = watch::channel(false);
    let sink = Sink {
        events,
        queue: queue.clone(),
    };
    tauri::async_runtime::spawn(async move {
        tokio::select! {
            // Also resolves when the handle is dropped.
            _ = stopped.wait_for(|s| *s) => {
                log::debug!("hls: loader stopped");
                sink.queue.abort();
            }
            outcome = run(client, cfg, sink.clone(), prefs) => {
                log::debug!("hls: loader finished: {outcome:?}");
                sink.finish(outcome);
            }
        }
    });
    Ok(LoaderHandle {
        queue,
        preference,
        stop,
    })
}

#[derive(Debug)]
pub(in crate::native_player) enum FetchError {
    Status(u16),
    Network(String),
    Stall,
    Invalid(&'static str),
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Master,
    Media,
}

impl FetchError {
    fn recovery(&self, kind: Kind) -> Recovery {
        match (self, kind) {
            (Self::Status(s), Kind::Master) => classify_master_status(*s),
            (Self::Status(s), Kind::Media) => classify_status(*s),
            _ => Recovery::Retry,
        }
    }
}

async fn send(client: &reqwest::Client, url: &Url) -> Result<reqwest::Response, FetchError> {
    let response = timeout(STALL_TIMEOUT, client.get(url.clone()).send())
        .await
        .map_err(|_| FetchError::Stall)?
        .map_err(|e| FetchError::Network(e.without_url().to_string()))?;
    let status = response.status();
    if !status.is_success() {
        return Err(FetchError::Status(status.as_u16()));
    }
    Ok(response)
}

async fn next_chunk(response: &mut reqwest::Response) -> Result<Option<Bytes>, FetchError> {
    timeout(STALL_TIMEOUT, response.chunk())
        .await
        .map_err(|_| FetchError::Stall)?
        .map_err(|e| FetchError::Network(e.without_url().to_string()))
}

/// All of a response, `limit` bytes at most, and its final URL.
async fn fetch_bytes(client: &reqwest::Client, url: &Url, limit: usize) -> Result<(Vec<u8>, Url), FetchError> {
    let mut response = send(client, url).await?;
    let base = response.url().clone();
    let mut body = Vec::new();
    while let Some(chunk) = next_chunk(&mut response).await? {
        body.extend_from_slice(&chunk);
        if body.len() > limit {
            return Err(FetchError::Invalid("response too large"));
        }
    }
    Ok((body, base))
}

/// A playlist's text and its final URL (the base for relative URIs).
pub(in crate::native_player) async fn fetch_text(
    client: &reqwest::Client,
    url: &Url,
) -> Result<(String, Url), FetchError> {
    let (body, base) = fetch_bytes(client, url, MAX_PLAYLIST_BYTES).await?;
    let text = String::from_utf8(body).map_err(|_| FetchError::Invalid("playlist not UTF-8"))?;
    Ok((text, base))
}

/// Fetches and parses a playlist, retrying with [`BACKOFF`].
async fn fetch_playlist<T>(
    client: &reqwest::Client,
    url: &Url,
    kind: Kind,
    parse: fn(&str, &Url) -> Result<T, PlaylistError>,
) -> Flow<T> {
    if url.scheme() != "https" {
        log::warn!("hls: {kind:?} playlist is not https");
        return Err(Outcome::NeedsNewSource);
    }
    let mut attempt = 0;
    loop {
        let result = match fetch_text(client, url).await {
            Ok((text, base)) => parse(&text, &base).map_err(|e| {
                log::debug!("hls: {kind:?} playlist: {e}");
                FetchError::Invalid("unparsable playlist")
            }),
            Err(e) => Err(e),
        };
        let error = match result {
            Ok(v) => return Ok(v),
            Err(e) => e,
        };
        let recovery = error.recovery(kind);
        log::warn!(
            "hls: {kind:?} playlist failed ({error:?}), attempt {}",
            attempt + 1
        );
        if recovery != Recovery::Retry {
            return Err(recovery.into());
        }
        let Some(wait) = BACKOFF.get(attempt) else {
            return Err(match (kind, error) {
                (Kind::Media, FetchError::Status(404)) => Outcome::MediaGone,
                _ => Outcome::NeedsNewSource,
            });
        };
        sleep(*wait).await;
        attempt += 1;
    }
}

fn queue_cap(bandwidth_bps: u64) -> usize {
    ((bandwidth_bps / 8 * QUEUE_SECONDS) as usize).max(MIN_QUEUE_BYTES)
}

/// The recording's variant closest to the live one: same name, same height, else the best below.
fn match_variant(variants: &[Variant], want: &Variant) -> usize {
    variants
        .iter()
        .position(|v| v.name == want.name)
        .or_else(|| variants.iter().position(|v| v.height == want.height))
        .or_else(|| variants.iter().position(|v| v.height <= want.height))
        .unwrap_or(variants.len().saturating_sub(1))
}

/// Appends `chunk` to `carry` and splits off the whole TS packets, keeping the rest in `carry`.
fn whole_packets(carry: &mut Vec<u8>, chunk: Bytes) -> Bytes {
    if carry.is_empty() && chunk.len() % TS_PACKET == 0 {
        return chunk;
    }
    carry.extend_from_slice(&chunk);
    let whole = carry.len() - carry.len() % TS_PACKET;
    let rest = carry.split_off(whole);
    Bytes::from(std::mem::replace(carry, rest))
}

/// The event for a playlist with or without an ad, unless `reported` has it already.
fn ad_change(reported: &mut Option<bool>, ad: bool) -> Option<LoaderEvent> {
    (reported.replace(ad) != Some(ad)).then_some(LoaderEvent::Ad(ad))
}

/// What the segments' bytes are.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Container {
    Ts,
    Fmp4,
}

fn container(seg: &Segment) -> Container {
    if seg.init.is_some() {
        Container::Fmp4
    } else {
        Container::Ts
    }
}

/// Whether bytes of `next` may follow those of `prev` in the queue: mpv opened it as the one it is.
fn may_follow(prev: Container, next: Container) -> bool {
    prev == next
}

/// `seg`'s container, when it may follow what is in the queue (`prev`).
fn next_container(prev: Option<Container>, seg: &Segment) -> Flow<Container> {
    let next = container(seg);
    if prev.is_some_and(|prev| !may_follow(prev, next)) {
        log::info!("hls: segment {} is {next:?}, not {prev:?}; starting over", seg.seq);
        return Err(Outcome::NeedsNewSource);
    }
    Ok(next)
}

/// Whether an init segment with these time scales goes into the queue: only the first one does. The demuxer keeps its
/// time scales and skips every later one, so one with others needs a new source.
fn init_use(first: Option<&[(u32, u32)]>, scales: &[(u32, u32)]) -> Flow<bool> {
    match first {
        _ if scales.is_empty() => Err(Outcome::NeedsNewSource),
        None => Ok(true),
        Some(first) if first == scales => Ok(false),
        Some(_) => Err(Outcome::NeedsNewSource),
    }
}

/// Whether playback can go on at the next segment after one that broke off, the `in_a_row`th. An fMP4 demuxer would read
/// the next one as the rest of it.
fn can_skip_rest(container: Container, in_a_row: u32) -> bool {
    container == Container::Ts && in_a_row <= MAX_CUT_SHORT
}

/// The init segment last seen.
struct Init {
    uri: Url,
    scales: Vec<(u32, u32)>,
}

struct Recording {
    variants: Vec<Variant>,
    cur: usize,
    playlist: MediaPlaylist,
}

/// A segment fetch that went through.
struct Fetched {
    bytes: u64,
    /// Download time without encoder (and queue) waits.
    network_ms: f64,
}

enum SegmentError {
    /// Nothing reached the queue: the segment may be retried.
    Failed(FetchError),
    /// Some bytes reached the queue: the rest of the segment is skipped.
    CutShort(FetchError),
    Closed,
}

struct Loader {
    client: reqwest::Client,
    sink: Sink,
    prefs: watch::Receiver<(Preference, Option<u32>)>,
    variants: Vec<Variant>,
    cur: usize,
    throughput: Throughput,
    /// Segments in a row fetched at least as fast as they play (for auto up-switches).
    clean: u32,
    cut_short: u32,
    live: MediaPlaylist,
    live_refresh_at: Instant,
    ad_reported: Option<bool>,
    recording: Option<Recording>,
    planner: Planner,
    /// What is in the queue; `None` before the first segment.
    container: Option<Container>,
    init: Option<Init>,
    epoch: Instant,
}

async fn run(
    client: reqwest::Client,
    cfg: LoaderConfig,
    sink: Sink,
    prefs: watch::Receiver<(Preference, Option<u32>)>,
) -> Outcome {
    let master_url = cfg.master_url.clone();
    let outcome = match Loader::open(client.clone(), cfg, sink, prefs).await {
        Ok(mut loader) => match loader.pump().await {
            Err(o) => o,
            Ok(never) => match never {},
        },
        Err(o) => o,
    };
    if outcome != Outcome::MediaGone {
        return outcome;
    }
    log::debug!("hls: media playlist gone; checking the master playlist");
    let master = fetch_text(&client, &master_url).await.map(|_| ());
    outcome_after_media_gone(master)
}

enum Never {}

impl Loader {
    async fn open(
        client: reqwest::Client,
        cfg: LoaderConfig,
        sink: Sink,
        prefs: watch::Receiver<(Preference, Option<u32>)>,
    ) -> Flow<Self> {
        let variants = fetch_playlist(&client, &cfg.master_url, Kind::Master, parse_master).await?;
        sink.emit(LoaderEvent::Qualities(variants.clone()));
        let (pref, audio_only) = *prefs.borrow();
        let auto_start = variants
            .iter()
            .position(|v| v.height <= AUTO_START_HEIGHT)
            .unwrap_or(0);
        let cur = choose_variant(&variants, pref, audio_only, None, auto_start, 0);
        log::debug!("hls: starting on {}", variants[cur].name);
        sink.emit(LoaderEvent::Variant(cur));
        sink.queue.set_cap(queue_cap(variants[cur].bandwidth));
        let live = fetch_playlist(&client, &variants[cur].uri, Kind::Media, parse_media).await?;
        if let Some(pdt_ms) = live_edge_ms(&live) {
            sink.emit(LoaderEvent::LiveEdge { pdt_ms });
        }
        let live_refresh_at = Instant::now() + refresh_delay(&live, true);
        let offset_s = if cfg.low_latency {
            LOW_LATENCY_OFFSET_S
        } else {
            LIVE_OFFSET_S
        };

        let before_window = |ms: i64| {
            live.segments
                .iter()
                .find_map(|s| s.pdt_ms)
                .is_some_and(|first| ms < first)
        };
        let mut recording = None;
        if let (StartAt::Wall(ms), Some(url)) = (cfg.start, &cfg.recording_url) {
            if before_window(ms) {
                match open_recording(&client, url, &variants[cur]).await {
                    Ok(r) => recording = Some(r),
                    // Without it, start at the live window's beginning.
                    Err(o) => log::warn!("hls: recording unavailable ({o:?}); starting live"),
                }
            }
        }
        let source = if recording.is_some() {
            Source::Recording
        } else {
            Source::Live
        };
        Ok(Self {
            client,
            sink,
            prefs,
            variants,
            cur,
            throughput: Throughput::new(),
            clean: 0,
            cut_short: 0,
            live,
            live_refresh_at,
            ad_reported: None,
            recording,
            planner: Planner::new(source, cfg.start, offset_s),
            container: None,
            init: None,
            epoch: Instant::now(),
        })
    }

    fn now_ms(&self) -> f64 {
        self.epoch.elapsed().as_secs_f64() * 1000.0
    }

    fn on_recording(&self) -> bool {
        self.planner.source() == Source::Recording && self.recording.is_some()
    }

    async fn pump(&mut self) -> Flow<Never> {
        loop {
            if Instant::now() >= self.live_refresh_at {
                match self.refresh_live().await {
                    Ok(()) => {}
                    // The recording doesn't need the live playlist; try again later.
                    Err(o) if self.on_recording() => {
                        log::warn!("hls: live refresh failed during DVR ({o:?})");
                        self.live_refresh_at = Instant::now() + BACKOFF[2];
                    }
                    Err(o) => return Err(o),
                }
            }
            if let Some(event) = ad_change(&mut self.ad_reported, self.live.ad) {
                self.sink.emit(event);
            }
            let step = match (self.planner.source(), &self.recording) {
                (Source::Recording, Some(r)) => self.planner.next(&r.playlist, Some(&self.live)),
                _ => self.planner.next(&self.live, None),
            };
            if self.planner.source() == Source::Live && self.recording.take().is_some() {
                log::debug!("hls: left the recording for the live playlist");
            }
            match step {
                Step::Fetch(seg) => {
                    let want = self.wanted_variant();
                    if want != self.cur {
                        self.switch_variant(want).await?;
                        continue; // re-plan on the new variant's playlist
                    }
                    self.fetch_segment(&seg).await?;
                }
                Step::Wait if self.on_recording() => {
                    sleep(self.recording_refresh_delay()).await;
                    self.refresh_recording().await?;
                }
                Step::Wait => sleep_until(self.live_refresh_at).await,
                Step::End => return Err(Outcome::Ended),
            }
        }
    }

    fn wanted_variant(&self) -> usize {
        let (pref, audio_only) = *self.prefs.borrow();
        choose_variant(
            &self.variants,
            pref,
            audio_only,
            self.throughput.estimate_bps(),
            self.cur,
            self.clean,
        )
    }

    fn recording_refresh_delay(&self) -> Duration {
        let target = self
            .recording
            .as_ref()
            .map_or(0.0, |r| r.playlist.target_duration);
        Duration::from_secs_f64(target).max(MIN_RECORDING_REFRESH)
    }

    async fn refresh_live(&mut self) -> Flow<()> {
        let url = self.variants[self.cur].uri.clone();
        let p = fetch_playlist(&self.client, &url, Kind::Media, parse_media).await?;
        let last_seq = |p: &MediaPlaylist| p.segments.last().map(|s| s.seq);
        let changed = last_seq(&p) != last_seq(&self.live);
        self.live_refresh_at = Instant::now() + refresh_delay(&p, changed);
        self.live = p;
        if let Some(pdt_ms) = live_edge_ms(&self.live) {
            self.sink.emit(LoaderEvent::LiveEdge { pdt_ms });
        }
        Ok(())
    }

    async fn refresh_recording(&mut self) -> Flow<()> {
        let Some(r) = &mut self.recording else {
            return Ok(());
        };
        let url = r.variants[r.cur].uri.clone();
        r.playlist = fetch_playlist(&self.client, &url, Kind::Media, parse_media).await?;
        Ok(())
    }

    /// Switches to variant `want` at a segment boundary.
    async fn switch_variant(&mut self, want: usize) -> Flow<()> {
        log::debug!(
            "hls: variant {} -> {}",
            self.variants[self.cur].name,
            self.variants[want].name
        );
        match (self.planner.source(), &mut self.recording) {
            (Source::Recording, Some(r)) => {
                let idx = match_variant(&r.variants, &self.variants[want]);
                if idx != r.cur {
                    let url = r.variants[idx].uri.clone();
                    let p = fetch_playlist(&self.client, &url, Kind::Media, parse_media).await?;
                    self.planner.remap(&p);
                    r.cur = idx;
                    r.playlist = p;
                }
                // Follow along on live (edge events, the hand-over) from the next loop.
                self.live_refresh_at = Instant::now();
            }
            _ => {
                let url = self.variants[want].uri.clone();
                let p = fetch_playlist(&self.client, &url, Kind::Media, parse_media).await?;
                self.planner.remap(&p);
                self.live_refresh_at = Instant::now() + refresh_delay(&p, true);
                self.live = p;
            }
        }
        self.cur = want;
        self.clean = 0;
        self.sink
            .queue
            .set_cap(queue_cap(self.variants[want].bandwidth));
        self.sink.emit(LoaderEvent::Variant(want));
        Ok(())
    }

    /// Makes sure the init segment `seg` needs is known, and in the queue when it is the first one.
    async fn load_init(&mut self, uri: &Url) -> Flow<()> {
        if self.init.as_ref().is_some_and(|init| init.uri == *uri) {
            return Ok(());
        }
        if uri.scheme() != "https" {
            log::warn!("hls: the init segment is not https");
            return Err(Outcome::NeedsNewSource);
        }
        let mut attempt = 0;
        let bytes = loop {
            let error = match fetch_bytes(&self.client, uri, MAX_INIT_BYTES).await {
                Ok((bytes, _)) => break bytes,
                Err(e) => e,
            };
            log::warn!("hls: init segment failed ({error:?}), attempt {}", attempt + 1);
            let recovery = error.recovery(Kind::Media);
            let Some(wait) = BACKOFF.get(attempt).filter(|_| recovery == Recovery::Retry) else {
                return Err(recovery.into());
            };
            sleep(*wait).await;
            attempt += 1;
        };
        let scales = fmp4::timescales(&bytes);
        let first = self.init.as_ref().map(|init| init.scales.as_slice());
        if init_use(first, &scales).inspect_err(|_| log::warn!("hls: the init segment has other tracks; starting over"))? {
            self.sink.queue.push(bytes.into()).await.map_err(|_| Outcome::Closed)?;
        }
        self.init = Some(Init { uri: uri.clone(), scales });
        Ok(())
    }

    /// Streams `seg` into the queue, retrying failures that happen before any byte got through.
    async fn fetch_segment(&mut self, seg: &Segment) -> Flow<()> {
        if seg.uri.scheme() != "https" {
            log::warn!("hls: segment {} is not https", seg.seq);
            return Err(Outcome::NeedsNewSource);
        }
        let container = next_container(self.container, seg)?;
        self.container = Some(container);
        if let Some(uri) = &seg.init {
            self.load_init(uri).await?;
        }
        let mut attempt = 0;
        loop {
            let error = match self.stream_segment(seg).await {
                Ok(f) => {
                    self.throughput.sample(f.bytes, f.network_ms);
                    let fast = f.network_ms <= seg.duration * 1000.0;
                    self.clean = if fast { self.clean + 1 } else { 0 };
                    self.cut_short = 0;
                    self.planner.done(seg);
                    return Ok(());
                }
                Err(SegmentError::Closed) => return Err(Outcome::Closed),
                Err(SegmentError::CutShort(e)) => {
                    log::warn!("hls: segment {} cut short ({e:?})", seg.seq);
                    self.clean = 0;
                    self.cut_short += 1;
                    if !can_skip_rest(container, self.cut_short) {
                        return Err(Outcome::NeedsNewSource);
                    }
                    self.planner.done(seg);
                    return Ok(());
                }
                Err(SegmentError::Failed(e)) => e,
            };
            let recovery = error.recovery(Kind::Media);
            log::warn!(
                "hls: segment {} failed ({error:?}), attempt {}",
                seg.seq,
                attempt + 1
            );
            self.clean = 0;
            if recovery != Recovery::Retry {
                return Err(recovery.into());
            }
            let Some(wait) = BACKOFF.get(attempt) else {
                return Err(Outcome::NeedsNewSource);
            };
            sleep(*wait).await;
            attempt += 1;
        }
    }

    async fn stream_segment(&self, seg: &Segment) -> Result<Fetched, SegmentError> {
        let requested = self.now_ms();
        let mut response = send(&self.client, &seg.uri)
            .await
            .map_err(SegmentError::Failed)?;
        let mut start = requested;
        let mut last_chunk: Option<f64> = None;
        let mut bytes = 0u64;
        let mut carry = Vec::new();
        let scales = self.init.as_ref().filter(|_| seg.init.is_some()).map(|init| init.scales.as_slice());
        // The segment's first bytes, until its first PTS turns up.
        let mut head: Option<Vec<u8>> = Some(Vec::new());
        let mut pushed = false;
        loop {
            let chunk = match next_chunk(&mut response).await {
                Ok(Some(c)) => c,
                Ok(None) => break,
                Err(e) if pushed => return Err(SegmentError::CutShort(e)),
                Err(e) => return Err(SegmentError::Failed(e)),
            };
            // Gaps between chunks (the encoder producing a prefetch segment, or the queue being
            // full) are not network time.
            let now = self.now_ms();
            if let Some(last) = last_chunk {
                start = discount_encoder_wait(start, last, now);
            }
            last_chunk = Some(now);
            bytes += chunk.len() as u64;
            let packets = if scales.is_some() { chunk } else { whole_packets(&mut carry, chunk) };
            if packets.is_empty() {
                continue;
            }
            if let Some(h) = &mut head {
                h.extend_from_slice(&packets);
                let first = match scales {
                    Some(scales) => fmp4::first_time_s(h, scales),
                    None => first_pts_s(h),
                };
                if let Some(pts) = first {
                    self.report_segment(seg, pts);
                    head = None;
                } else if h.len() >= PTS_SCAN_BYTES {
                    log::debug!("hls: no PTS in segment {}'s first bytes", seg.seq);
                    head = None;
                }
            }
            self.sink
                .queue
                .push(packets)
                .await
                .map_err(|_| SegmentError::Closed)?;
            pushed = true;
        }
        if !carry.is_empty() {
            log::debug!(
                "hls: segment {} ends mid-packet; dropped {} bytes",
                seg.seq,
                carry.len()
            );
        }
        Ok(Fetched {
            bytes,
            network_ms: last_chunk.unwrap_or(start) - start,
        })
    }

    fn report_segment(&self, seg: &Segment, first_pts_s: f64) {
        let Some(pdt_ms) = seg.pdt_ms else {
            log::debug!("hls: segment {} has no date; not on the timeline", seg.seq);
            return;
        };
        self.sink.emit(LoaderEvent::Segment(SegmentInfo {
            seq: seg.seq,
            pdt_ms,
            duration_s: seg.duration,
            first_pts_s,
            variant: self.cur,
            wraps: container(seg) == Container::Ts,
        }));
    }
}

async fn open_recording(
    client: &reqwest::Client,
    url: &Url,
    live_variant: &Variant,
) -> Flow<Recording> {
    let variants = fetch_playlist(client, url, Kind::Master, parse_master).await?;
    let cur = match_variant(&variants, live_variant);
    let playlist = fetch_playlist(client, &variants[cur].uri, Kind::Media, parse_media).await?;
    log::debug!("hls: DVR from the recording ({})", variants[cur].name);
    Ok(Recording {
        variants,
        cur,
        playlist,
    })
}

#[cfg(test)]
mod tests {
    use super::super::planner::tests::{fetched_seqs, live, recording, REC_FIRST_PDT_MS};
    use super::*;

    #[test]
    fn classifies_http_status_for_recovery() {
        assert_eq!(classify_status(403), Recovery::NeedsNewSource);
        assert_eq!(classify_status(401), Recovery::NeedsNewSource);
        assert_eq!(classify_status(404), Recovery::Retry);
        assert_eq!(classify_status(500), Recovery::Retry);
        assert_eq!(classify_status(503), Recovery::Retry);
        assert_eq!(classify_status(429), Recovery::Retry);
        assert_eq!(classify_master_status(404), Recovery::Ended);
        assert_eq!(classify_master_status(403), Recovery::NeedsNewSource);
        assert_eq!(classify_master_status(502), Recovery::Retry);
    }

    #[test]
    fn ended_playlist_stops_after_last_segment() {
        let rec = recording();
        // The live playlist has ended too, a day before: nothing newer to continue on.
        let mut ended_live = live();
        ended_live.ended = true;
        let mut planner = Planner::new(
            Source::Recording,
            StartAt::Wall(REC_FIRST_PDT_MS + 1000),
            4.5,
        );
        let (seqs, step) = fetched_seqs(&mut planner, &rec, Some(&ended_live));
        assert_eq!(seqs, [0, 1, 2]);
        assert_eq!(step, Step::End);

        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        let sink = Sink {
            events: tx,
            queue: ByteQueue::new(1024),
        };
        sink.end();
        assert_eq!(rx.try_recv(), Ok(LoaderEvent::Ended));
        assert_eq!(sink.queue.read_blocking(&mut [0u8; 8]), 0);

        // An ended live playlist ends after its last segment.
        let mut planner = Planner::new(Source::Live, StartAt::LiveEdge, 4.5);
        let (seqs, step) = fetched_seqs(&mut planner, &ended_live, None);
        assert_eq!(seqs, [6840, 6841, 6842]);
        assert_eq!(step, Step::End);
    }

    #[test]
    fn media_playlist_404s_end_only_when_the_master_is_gone_too() {
        let gone = || Err(FetchError::Status(404));
        assert_eq!(outcome_after_media_gone(gone()), Outcome::Ended);
        assert_eq!(outcome_after_media_gone(Ok(())), Outcome::NeedsNewSource);
        assert_eq!(
            outcome_after_media_gone(Err(FetchError::Status(403))),
            Outcome::NeedsNewSource
        );
        assert_eq!(
            outcome_after_media_gone(Err(FetchError::Stall)),
            Outcome::NeedsNewSource
        );
        // Media 404s after retries become MediaGone; a master 404 is Ended without that step.
        assert_eq!(
            FetchError::Status(404).recovery(Kind::Media),
            Recovery::Retry
        );
    }

    #[test]
    fn unknown_recording_urls_are_dropped_not_fatal() {
        let ok = Url::parse("https://stream.kick.com/a/media/hls/master.m3u8").unwrap();
        assert_eq!(allowed_recording_url(Some(ok.clone())), Some(ok));
        let vod = Url::parse("https://web.kick.com/api/v1/stream/manifest.m3u8?init=abc").unwrap();
        assert_eq!(allowed_recording_url(Some(vod.clone())), None);
        assert_eq!(allowed_recording_url(None), None);
        // Only the master URL makes start() fail.
        let (tx, _rx) = tokio::sync::mpsc::unbounded_channel();
        let bad_master = LoaderConfig {
            master_url: vod.clone(),
            recording_url: None,
            low_latency: true,
            preference: Preference::Auto,
            audio_only: None,
            start: StartAt::LiveEdge,
        };
        assert!(start(bad_master, tx).is_err());
    }

    #[test]
    fn a_container_change_needs_a_new_source() {
        use Container::{Fmp4, Ts};
        for (prev, next, expected) in [(Ts, Ts, true), (Fmp4, Fmp4, true), (Ts, Fmp4, false), (Fmp4, Ts, false)] {
            assert_eq!(may_follow(prev, next), expected, "{prev:?} {next:?}");
        }
        let ts = live().segments.remove(0);
        let fmp4 = Segment { init: Some(ts.uri.clone()), ..ts.clone() };
        assert_eq!(next_container(None, &ts), Ok(Ts));
        assert_eq!(next_container(None, &fmp4), Ok(Fmp4));
        assert_eq!(next_container(Some(Fmp4), &fmp4), Ok(Fmp4));
        assert_eq!(next_container(Some(Ts), &fmp4), Err(Outcome::NeedsNewSource));
        assert_eq!(next_container(Some(Fmp4), &ts), Err(Outcome::NeedsNewSource));
    }

    #[test]
    fn only_the_first_init_segment_is_played() {
        let scales = vec![(1, 48_000), (2, 1_000_000)];
        assert_eq!(init_use(None, &scales), Ok(true));
        assert_eq!(init_use(Some(&scales), &scales), Ok(false), "another variant's");
        // The demuxer keeps the first one's: times of the next would be wrong.
        assert_eq!(init_use(Some(&scales), &[(1, 48_000), (2, 90_000)]), Err(Outcome::NeedsNewSource));
        assert_eq!(init_use(None, &[]), Err(Outcome::NeedsNewSource), "no init segment at all");
    }

    #[test]
    fn a_fragment_that_breaks_off_cannot_be_skipped() {
        assert!(can_skip_rest(Container::Ts, 1));
        assert!(!can_skip_rest(Container::Ts, MAX_CUT_SHORT + 1));
        assert!(!can_skip_rest(Container::Fmp4, 1));
    }

    #[test]
    fn an_ad_is_reported_when_it_starts_and_ends() {
        let mut reported = None;
        let events: Vec<_> = [false, false, true, true, false].map(|ad| ad_change(&mut reported, ad)).into();
        // The first playlist's too: a source loaded during an ad may have none.
        let expected = [Some(LoaderEvent::Ad(false)), None, Some(LoaderEvent::Ad(true)), None, Some(LoaderEvent::Ad(false))];
        assert_eq!(events, expected);
    }

    #[test]
    fn whole_packets_carry_partial_packets_to_the_next_chunk() {
        let mut carry = Vec::new();
        let aligned = Bytes::from(vec![0x47u8; 376]);
        assert_eq!(whole_packets(&mut carry, aligned.clone()), aligned);
        assert!(whole_packets(&mut carry, Bytes::from(vec![1u8; 100])).is_empty());
        assert_eq!(
            whole_packets(&mut carry, Bytes::from(vec![2u8; 300])).len(),
            376
        );
        assert_eq!(carry.len(), 24);
    }

    #[test]
    fn queue_holds_30_seconds_of_the_variant_with_a_floor() {
        assert_eq!(queue_cap(8_000_000), 30_000_000);
        assert_eq!(queue_cap(160_000), MIN_QUEUE_BYTES);
    }

    #[test]
    fn recording_variant_matches_live_by_name_then_height() {
        let master = include_str!("fixtures/kick_master.m3u8");
        let base = Url::parse("https://stream.kick.com/a/media/hls/master.m3u8").unwrap();
        let v = parse_master(master, &base).unwrap();
        assert_eq!(match_variant(&v, &v[2]), 2);
        let mut odd = v[1].clone();
        odd.name = "custom".into();
        assert_eq!(match_variant(&v, &odd), 1);
        odd.height = 1;
        assert_eq!(match_variant(&v, &odd), v.len() - 1);
    }
}

//! Live streams: a loader session for each open, seek and go-live.

use std::sync::atomic::Ordering;

use reqwest::Url;
use tokio::sync::mpsc::unbounded_channel;

use super::events::spawn_events;
use super::state::{lock, playing_core, set_session, Playback, Playbacks, LIVE, NEXT_ID, PLAYBACK, SOUND};
use super::{core_for, prepare, stop};
use crate::native_player::hls::abr::Preference;
use crate::native_player::hls::loader::{self, LoaderConfig, LoaderHandle, StartAt};
use crate::native_player::mpv::MpvSession;
use crate::native_player::players::PlayerId;
use crate::native_player::{file_source, https_url, protocol, surface};

#[derive(Clone)]
pub(super) struct Source {
    pub(super) master_url: Url,
    pub(super) recording_url: Option<Url>,
    pub(super) low_latency: bool,
    pub(super) preference: Option<u32>,
    pub(super) audio_only: Option<u32>,
}

pub(super) struct LivePlayback {
    pub(super) id: u64,
    pub(super) loader: LoaderHandle,
    pub(super) source: Source,
}

pub(super) fn preference(height: Option<u32>) -> Preference {
    height.map_or(Preference::Auto, Preference::Height)
}

/// Starts a new loader session for `player` with `source` at `at` and loads it, replacing its current one.
pub(super) fn start(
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

fn parse_recording(url: Option<String>) -> Option<Url> {
    let url = url?;
    match https_url(&url) {
        Some(url) => Some(url),
        None => {
            log::warn!("native player: invalid recording URL; seeking without it");
            None
        }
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
    let master_url = https_url(&url).ok_or("invalid stream URL")?;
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

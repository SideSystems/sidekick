//! The native player's controller (Linux): loader sessions, the PTS→wall-clock timeline, and the
//! `native-player://…` events. The Tauri commands in `commands.rs` call into it.
//!
//! Players have IDs, chosen by the page; `Players` says which core each one has, and every event names its player.
//! Several play at once, each in a core and on a view of its own (see `surface`).
//! Each open, seek and go-live starts a new loader session (`sidekick-hls://<id>`); events from an
//! older session, or for a player that is not open, are dropped.
//! Finite media (`open_file`) has no loader: mpv opens it itself (see `file_source.rs`). Each load has a session ID of
//! its own all the same; a seek is mpv's.
//!
//! Threading: whatever opens or closes a player, and `set_rect`, runs on the GTK main thread (the
//! cores and their render contexts are created and destroyed there; the rect must apply before the next frame), and so
//! does whatever loads a file into mpv. The rest only call mpv's thread-safe client API and the
//! loader. mpv's callbacks (its event thread) and the loader's event task (Tauri's async runtime)
//! share `Live` behind a mutex;
//! commands take `PLAYBACK` before `LIVE`, the others take `LIVE` alone. `PLAYERS`, `SOUND` and `LOOPS` are
//! only held for a lookup or a change, never while taking another lock, calling mpv or GTK, or making or destroying a core.
//! URLs are never logged: they are signed.
//!
//! The files: here, giving players their cores and what applies to whatever they play; `stream` (live streams) and `file`
//! (finite media); `state` (what they share, with its locks); `events` (what mpv and the loader report) and `emit` (what
//! the page is told).

mod emit;
mod events;
mod file;
mod state;
mod stream;

#[cfg(test)]
pub(super) mod fixtures;
#[cfg(test)]
mod tests;

use std::sync::Arc;

pub use emit::{emit_fatal, set_emitter};
pub use events::add_spare;
pub use file::{open_file, seek, set_loop};
pub use state::open_players;
pub use stream::{go_live, open, seek_wall, set_recording};

use events::attach;
use file::load_file;
use state::{core_of, lock, playing_core, Playback, Playbacks, Sound, LIVE, LOOPS, PLAYBACK, PLAYERS, SOUND};

use super::mpv::MpvSession;
use super::owner::{ids_of, owners, slot_of};
use super::players::PlayerId;
use super::surface::rect::{CssRect, Fit};
use super::{audio_filter, heard, protocol, surface};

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

/// Stops the players of the window in `slot` without touching mpv: their surface is about to destroy the cores.
pub fn teardown(slot: u32) {
    let mut playbacks = lock(&PLAYBACK);
    for player in ids_of(&playbacks.keys().copied().collect::<Vec<_>>(), slot) {
        stop(&mut playbacks, player);
    }
    lock(&LIVE).retain(|&player, _| slot_of(player) != slot);
    drop(playbacks);
    lock(&PLAYERS).clear_window(slot);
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

/// Stops every player (mpv included) and returns which. Main thread only.
pub fn stop_all() -> Vec<PlayerId> {
    let players = open_players();
    stop_players(&players);
    players
}

fn stop_players(players: &[PlayerId]) {
    for &player in players {
        if let Err(e) = stop_player(player) {
            log::warn!("native player: could not stop player {player}: {e}");
        }
    }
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
    surface::ensure_core(slot_of(player))?;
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
    lock(&LOOPS).remove(&player);
    surface::on_main(move || {
        let stopped = stop_player(player);
        surface::forget(player);
        stopped
    })
    // No surface: nothing was ever open.
    .unwrap_or(Ok(()))
}

/// Closes every player of window `label`; the other windows' play on.
pub fn close_all(label: &str) -> Result<(), String> {
    let Some(slot) = owners().known(label) else {
        return Ok(());
    };
    lock(&SOUND).retain(|&player, _| slot_of(player) != slot);
    lock(&LOOPS).retain(|&player, _| slot_of(player) != slot);
    surface::on_main(move || {
        stop_players(&ids_of(&open_players(), slot));
        surface::forget_window(slot);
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

pub fn set_audio(player: PlayerId, audio: Option<audio_filter::AudioShape>) -> Result<(), String> {
    let chain = match audio {
        Some(shape) => audio_filter::af_chain(&shape)?,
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

/// Up to the last `seconds` of sound that `player` played, before volume and mute (see `heard.rs`). Blocks for a moment.
pub fn heard(player: PlayerId, seconds: f64) -> Result<Vec<u8>, String> {
    if !(1.0..=60.0).contains(&seconds) {
        return Err("between 1 and 60 seconds can be heard".into());
    }
    // A reused core may still have the last player's file.
    if !lock(&LIVE).get(&player).is_some_and(|live| live.id != 0 && !live.others_file) {
        return Err("nothing is playing".into());
    }
    heard::last_seconds(&*playing_core(player)?, seconds)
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
                .set_preference(stream::preference(preference), audio_only);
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

//! Finite media (recordings, clips): mpv opens it itself, in the variant picked here.

use std::sync::atomic::Ordering;
use std::time::Instant;

use reqwest::Url;

use super::emit::{emit, qualities, Qualities, Whose, FAILED, QUALITIES};
use super::state::{core_of, lock, playing_core, Playback, Playbacks, LIVE, LOOPS, NEXT_ID, PLAYBACK, SOUND};
use super::{check_rate, check_volume, core_for, flag, prepare, stop};
use crate::native_player::file_source::{self, FileWatch};
use crate::native_player::hls::playlist::Variant;
use crate::native_player::loop_range::{loop_properties, LoopRange};
use crate::native_player::mpv::{MpvSession, MpvState};
use crate::native_player::players::PlayerId;
use crate::native_player::{https_url, surface};

/// Finite media.
pub(super) struct FilePlayback {
    /// The session: another one with every load.
    pub(super) id: u64,
    pub(super) url: Url,
    /// `None` until they are known; then empty when `url` is a media playlist itself.
    pub(super) variants: Option<Vec<Variant>>,
    /// The variant that plays, as an index into `variants`.
    pub(super) level: Option<usize>,
    pub(super) preference: Option<u32>,
    /// Automatic quality takes no variant before this one: those stalled.
    pub(super) cap: Option<usize>,
    /// The second last asked for, by the open or a seek.
    pub(super) start_s: f64,
}

impl FilePlayback {
    /// The variant to play; `None` when there are none to choose from.
    pub(super) fn pick(&self) -> Option<usize> {
        let variants = self.variants.as_deref().filter(|v| !v.is_empty())?;
        Some(file_source::pick_variant(variants, self.preference, self.cap))
    }

    /// Automatic quality leaves out the variant that plays, and those above it. False when there is nothing below.
    pub(super) fn step_down(&mut self) -> bool {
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

/// A new session for `player`'s file, to be loaded in variant `level`. mpv has the last file, or this one in another
/// variant, until it has opened it.
pub(super) fn file_session(player: PlayerId, level: Option<usize>) -> u64 {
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
pub(super) fn file_is_opening(player: PlayerId) -> bool {
    lock(&LIVE).get(&player).is_some_and(|live| live.others_file)
}

/// Loads the variant `file` calls for, at the second and in the pause it is in. Main thread only.
pub(super) fn load_file(core: &MpvSession, player: PlayerId, file: &mut FilePlayback) -> Result<(), String> {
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
    let url = https_url(url.as_str()).ok_or("the variant is not https")?;
    for (name, value) in file_source::file_properties(start_s, file_source::ca_file()) {
        core.set(name, &value)?;
    }
    core.set("pause", flag(paused))?;
    file.id = file_session(player, file.level);
    core.load(url.as_str(), file.id)
}

/// The playlist of session `id` has arrived, or not. Main thread only: the player can't change between the steps.
pub(super) fn file_found(player: PlayerId, id: u64, found: Result<Vec<Variant>, String>) {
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
pub(super) fn step_down(player: PlayerId, id: u64) {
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

pub(super) fn file_of(playbacks: &mut Playbacks, player: PlayerId) -> Option<&mut FilePlayback> {
    match playbacks.get_mut(&player)? {
        Playback::File(file) => Some(file),
        Playback::Live(_) => None,
    }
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
        let range = lock(&LOOPS).get(&player).cloned().unwrap_or_default();
        repeat(&core, &range)?;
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

/// What finite media repeats from now on; kept for the player's opens.
pub fn set_loop(player: PlayerId, range: LoopRange) -> Result<(), String> {
    range.check()?;
    lock(&LOOPS).insert(player, range.clone());
    // A live stream repeats nothing, and without a core the open applies it.
    if file_of(&mut lock(&PLAYBACK), player).is_none() {
        return Ok(());
    }
    core_of(player).map_or(Ok(()), |core| repeat(&core, &range))
}

pub(super) fn repeat(core: &MpvSession, range: &LoopRange) -> Result<(), String> {
    loop_properties(range).iter().try_for_each(|(name, value)| core.set(name, value))
}

/// A second of a recording; before its start is its start.
fn second(seconds: f64) -> Result<f64, String> {
    if seconds.is_finite() {
        Ok(seconds.max(0.0))
    } else {
        Err("not a second".into())
    }
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::{file_playback, variant};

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
}

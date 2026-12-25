//! What is shared of the players: the cores, what each one plays and what that reported. The order the locks are taken in
//! is in the module's description (`mod.rs`).

use std::collections::BTreeMap;
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::Instant;

use super::emit::{StatePayload, Throttle};
use super::file::FilePlayback;
use super::stream::LivePlayback;
use crate::native_player::file_source::{FileNews, FileWatch};
use crate::native_player::hls::timeline::{SegmentInfo, Timeline};
use crate::native_player::loop_range::LoopRange;
use crate::native_player::mpv::{MpvSession, MpvState};
use crate::native_player::players::{PlayerId, Players};
use crate::native_player::surface::rect::picture_aspect;

/// Timeline entries this far behind the playback position are dropped.
const PRUNE_BEHIND_S: f64 = 60.0;

/// What the event paths share of one player: its current session and what that reported.
#[derive(Default)]
pub(super) struct Live {
    /// The current session, a loader's or a file's; 0 when nothing plays.
    pub(super) id: u64,
    /// mpv may still report another file: the last one of the player that had the core before, or the one this file
    /// replaces. Until this player's stream is found, or mpv has opened its file.
    pub(super) others_file: bool,
    /// Set while the player has finite media.
    pub(super) file: Option<FileWatch>,
    pub(super) timeline: Timeline,
    pub(super) last_segment: Option<SegmentInfo>,
    pub(super) live_edge_ms: Option<i64>,
    pub(super) variant: Option<usize>,
    /// The picture's width / height, as the surface was last told.
    pub(super) aspect: Option<f64>,
    pub(super) throttle: Throttle,
}

impl Live {
    pub(super) fn reset(&mut self, id: u64) {
        *self = Live {
            id,
            others_file: self.others_file,
            aspect: self.aspect,
            ..Live::default()
        };
    }

    /// Whether `state` has another picture size than the surface knows; keeps it.
    pub(super) fn aspect_changed(&mut self, state: &MpvState) -> bool {
        let aspect = picture_aspect(state.width, state.height);
        std::mem::replace(&mut self.aspect, aspect) != aspect
    }

    /// What `state` means for the file, if a file plays and `state` is about it.
    pub(super) fn file_news(&mut self, state: &MpvState, now: Instant) -> Option<FileNews> {
        if self.id == 0 || self.others_file {
            return None;
        }
        self.file.as_mut()?.observe(state, now)
    }

    /// The state event for `state`, `None` when it is not due.
    pub(super) fn payload(&mut self, player: PlayerId, state: &MpvState, now: Instant) -> Option<StatePayload> {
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

pub(super) enum Playback {
    Live(LivePlayback),
    File(FilePlayback),
}

/// The sound a player asked for. Kept for its opens: the page sends it before the first one, and a core that another
/// player used has that one's.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Sound {
    /// The enhancer's `af` value; empty: off.
    pub(super) af: String,
    /// mpv's scale, 0–100.
    pub(super) volume: f64,
    pub(super) muted: bool,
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

pub(super) type Playbacks = BTreeMap<PlayerId, Playback>;

/// The open players' cores and the spare. The surface owns the cores (it frees their render contexts first).
pub(super) static PLAYERS: Mutex<Players<Arc<MpvSession>>> = Mutex::new(Players::new());
/// What each player plays.
pub(super) static PLAYBACK: Mutex<Playbacks> = Mutex::new(BTreeMap::new());
/// An entry for each player from its open to its close.
pub(super) static LIVE: Mutex<BTreeMap<PlayerId, Live>> = Mutex::new(BTreeMap::new());
/// Until the page closes the player, opened or not.
pub(super) static SOUND: Mutex<BTreeMap<PlayerId, Sound>> = Mutex::new(BTreeMap::new());
/// What each player's finite media repeats, as `SOUND` until the page closes the player.
pub(super) static LOOPS: Mutex<BTreeMap<PlayerId, LoopRange>> = Mutex::new(BTreeMap::new());
pub(super) static NEXT_ID: AtomicU64 = AtomicU64::new(1);

pub(super) fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// `player`'s session is `id` now (0: none), with nothing reported yet.
pub(super) fn set_session(player: PlayerId, id: u64) {
    lock(&LIVE).entry(player).or_default().reset(id);
}

/// The players that are open or opening.
pub fn open_players() -> Vec<PlayerId> {
    lock(&LIVE).keys().copied().collect()
}

pub(super) fn core_of(player: PlayerId) -> Option<Arc<MpvSession>> {
    lock(&PLAYERS).get(player)
}

pub(super) fn playing_core(player: PlayerId) -> Result<Arc<MpvSession>, String> {
    core_of(player).ok_or_else(|| "the native player is not ready".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_player_without_a_session_reports_no_state() {
        let mut live = Live::default();
        assert!(live.payload(1, &MpvState::default(), Instant::now()).is_none());
        live.reset(5);
        let payload = live.payload(1, &MpvState::default(), Instant::now());
        assert_eq!(payload.expect("due").player, 1);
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
}

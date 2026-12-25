//! What mpv and the loader report, on their own threads: it goes into `LIVE` and on to the page.

use std::sync::Arc;
use std::time::Instant;

use tokio::sync::mpsc::UnboundedReceiver;

use super::emit::{emit, qualities, Ad, Qualities, Whose, AD, ENDED, FAILED, NEEDS_NEW_SOURCE, QUALITIES, STATE};
use super::file::step_down;
use super::state::{core_of, lock, LIVE, PLAYERS};
use crate::native_player::file_source::FileNews;
use crate::native_player::hls::loader::LoaderEvent;
use crate::native_player::hls::timeline::{SegmentInfo, Timeline};
use crate::native_player::mpv::{MpvSession, MpvState};
use crate::native_player::players::PlayerId;
use crate::native_player::surface;

/// 33-bit PTS at 90 kHz wraps after this many seconds.
const PTS_WRAP_S: f64 = 8_589_934_592.0 / 90_000.0;
/// Two segments whose PDT and PTS gaps differ by more than this are on different timelines.
const DISCONTINUITY_S: f64 = 1.0;

/// Routes `core`'s state to `player`'s `native-player://state`, and no longer to the player that had it before.
pub(super) fn attach(core: &MpvSession, player: PlayerId) {
    core.on_loaded(Box::new(move |id| file_loaded(player, id)));
    core.on_failed(Box::new(move |id| file_failed(player, id)));
    core.on_state(Box::new(move |state| on_state(player, state)));
}

/// The surface of the window in `slot` made a core: it waits for the next player there.
pub fn add_spare(slot: u32, core: Arc<MpvSession>) {
    // Never a second one: the surface makes a core only when it has none. It keeps its own handle, so nothing is lost.
    let _ = lock(&PLAYERS).add_spare(slot, core);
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

/// What a player is told when mpv can't open or play its file.
pub(super) fn file_failed(player: PlayerId, id: u64) {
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

pub(super) fn spawn_events(player: PlayerId, id: u64, mut events: UnboundedReceiver<LoaderEvent>) {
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
        LoaderEvent::Ad(playing) => {
            drop(all);
            emit(AD, Ad { player, playing });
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

/// Whether `next` starts a new timeline (an encoder restart, the recording handing over to live): its PTS gap
/// from `prev` (modulo the 33-bit wrap) doesn't match their PDT gap.
pub fn is_discontinuity(prev: &SegmentInfo, next: &SegmentInfo) -> bool {
    let wall_s = (next.pdt_ms - prev.pdt_ms) as f64 / 1000.0;
    let mut pts_s = next.first_pts_s - prev.first_pts_s;
    pts_s -= (pts_s / PTS_WRAP_S).round() * PTS_WRAP_S;
    (wall_s - pts_s).abs() > DISCONTINUITY_S
}

#[cfg(test)]
mod tests {
    use super::super::emit::AD;
    use super::super::fixtures::{record_events, sent, with_live};
    use super::super::state::set_session;
    use super::*;

    fn segment(seq: u64, pdt_ms: i64, first_pts_s: f64) -> SegmentInfo {
        SegmentInfo {
            seq,
            pdt_ms,
            duration_s: 2.0,
            first_pts_s,
            variant: 0,
            wraps: true,
        }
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
    fn an_ad_reaches_the_page() {
        record_events();
        set_session(925, 25);
        handle_event(925, 24, LoaderEvent::Ad(true));
        assert!(sent(925, AD).is_empty(), "an earlier session's");
        handle_event(925, 25, LoaderEvent::Ad(true));
        handle_event(925, 25, LoaderEvent::Ad(false));
        let playing: Vec<_> = sent(925, AD).iter().map(|p| p["playing"].clone()).collect();
        assert_eq!(playing, [true, false]);
        lock(&LIVE).remove(&925);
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
}

//! The `native-player://…` events the page gets: their names, their payloads and how often the state goes out.

use std::sync::OnceLock;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Runtime};

use crate::native_player::hls::playlist::Variant;
use crate::native_player::mpv::MpvState;
use crate::native_player::owner::{owners, Owners};
use crate::native_player::players::PlayerId;

pub const STATE: &str = "native-player://state";
pub const QUALITIES: &str = "native-player://qualities";
pub const NEEDS_NEW_SOURCE: &str = "native-player://needs-new-source";
/// An ad started or ended in the stream.
pub const AD: &str = "native-player://ad";
pub const ENDED: &str = "native-player://ended";
/// Finite media could not be opened or played.
pub const FAILED: &str = "native-player://failed";
pub const FATAL: &str = "native-player://fatal";

/// State events at most this often, unless something discrete (pause, eof, idle, …) changed.
const STATE_INTERVAL: Duration = Duration::from_millis(250);

/// Window, event, payload.
type Emit = Box<dyn Fn(&str, &str, Value) + Send + Sync>;
pub(super) static EMIT: OnceLock<Emit> = OnceLock::new();

/// Where events go: the app's windows. Set once, at install.
pub fn set_emitter<R: Runtime>(app: AppHandle<R>) {
    let _ = EMIT.set(Box::new(move |label, event, payload| {
        if let Err(e) = app.emit_to(label, event, payload) {
            log::warn!("native player: could not emit {event}: {e}");
        }
    }));
}

/// Sends `event` to the window of the player in `payload`, whose page knows it by its own ID.
pub(super) fn emit(event: &str, payload: impl Serialize) {
    let Some(emit) = EMIT.get() else { return };
    let value = match serde_json::to_value(payload) {
        Ok(value) => value,
        Err(e) => return log::warn!("native player: {event} payload: {e}"),
    };
    // Not while emitting: `owners` is locked by the commands too.
    let addressed = addressed(&owners(), value);
    if let Some((label, value)) = addressed {
        emit(&label, event, value);
    }
}

/// The window of the player in `payload`, and the payload with the page's ID of it instead of the backend's.
fn addressed(owners: &Owners, mut payload: Value) -> Option<(String, Value)> {
    let player = payload["player"].as_u64().and_then(|id| PlayerId::try_from(id).ok())?;
    let (slot, page_id) = Owners::split(player);
    let label = owners.label(slot)?.to_owned();
    payload["player"] = page_id.into();
    Some((label, payload))
}

/// The payload of an event that only names its player.
#[derive(Serialize)]
pub(super) struct Whose {
    pub(super) player: PlayerId,
}

/// `native-player://ad`.
#[derive(Serialize)]
pub(super) struct Ad {
    pub(super) player: PlayerId,
    pub(super) playing: bool,
}

#[derive(Serialize)]
struct Fatal<'a> {
    player: PlayerId,
    message: &'a str,
}

/// `native-player://qualities`.
#[derive(Serialize)]
pub(super) struct Qualities {
    pub(super) player: PlayerId,
    pub(super) qualities: Vec<Quality>,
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

#[cfg(test)]
mod tests {
    use super::super::fixtures::variant;
    use super::*;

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
    fn an_event_goes_to_its_players_window_with_the_pages_id() {
        let mut owners = Owners::default();
        let pip = owners.slot("pip-xqc");
        let payload = |player| serde_json::to_value(Whose { player }).unwrap();
        let (label, sent) = addressed(&owners, payload(Owners::global(pip, 3).unwrap())).unwrap();
        assert_eq!((label.as_str(), &sent["player"]), ("pip-xqc", &serde_json::json!(3)));
        let (label, sent) = addressed(&owners, payload(3)).unwrap();
        assert_eq!((label.as_str(), &sent["player"]), ("main", &serde_json::json!(3)));
        assert!(addressed(&owners, payload(Owners::global(9, 3).unwrap())).is_none(), "nobody has that slot");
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
}

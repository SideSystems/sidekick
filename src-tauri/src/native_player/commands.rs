//! The native player's Tauri API: commands the page calls (the `native-player://…` events it listens to
//! are in `player/emit.rs`). `player` is the ID the page gave the player; it never uses one twice, so a late
//! command can't hit another player. On Linux they call into `player`; elsewhere they fail with "native player
//! is Linux-only".

use super::loop_range::LoopRange;
use super::players::PlayerId;
use super::surface::rect::{CssRect, Fit};

#[cfg(target_os = "linux")]
pub use super::audio_filter::AudioShape;
/// Off Linux the command takes the same shape and ignores it.
#[cfg(not(target_os = "linux"))]
pub type AudioShape = serde_json::Value;

#[cfg(target_os = "linux")]
use super::player as imp;
#[cfg(not(target_os = "linux"))]
use other as imp;

/// Starts playing the live master playlist `url` a few seconds behind the live edge, replacing what `player` played. Other
/// players play on.
/// `preference`: a variant height, `None` for automatic. `audio_only_height`: audio-only mode (the lowest variant at
/// least this tall). `recording_url`: the broadcast's recording, for seeks before the live window.
#[tauri::command]
pub fn native_player_open(
    player: PlayerId,
    url: String,
    low_latency: bool,
    preference: Option<u32>,
    audio_only_height: Option<u32>,
    recording_url: Option<String>,
) -> Result<(), String> {
    imp::open(
        player,
        url,
        low_latency,
        preference,
        audio_only_height,
        recording_url,
    )
}

/// Plays finite media, a Kick recording's playlist, from the second `start_s`, replacing what `player` played.
/// Errors that come later are `native-player://failed`. `preference` as in `native_player_open`; `volume` and
/// `rate` as in `native_player_set`.
#[tauri::command]
pub fn native_player_open_file(
    player: PlayerId,
    url: String,
    start_s: f64,
    preference: Option<u32>,
    volume: f64,
    muted: bool,
    rate: f64,
) -> Result<(), String> {
    imp::open_file(player, url, start_s, preference, volume, muted, rate)
}

/// Goes to a second of finite media.
#[tauri::command]
pub fn native_player_seek(player: PlayerId, seconds: f64) -> Result<(), String> {
    imp::seek(player, seconds)
}

/// What finite media repeats: nothing, all of it or a part. Kept for the player's opens; applied at once if it plays.
#[tauri::command]
pub fn native_player_set_loop(player: PlayerId, range: LoopRange) -> Result<(), String> {
    imp::set_loop(player, range)
}

/// Closes the player: playback and the loader stop. One core stays (idle) for the next player.
#[tauri::command]
pub fn native_player_close(player: PlayerId) -> Result<(), String> {
    imp::close(player)
}

/// Closes every player: the first thing a newly loaded page asks for, since its IDs start over.
#[tauri::command]
pub fn native_player_close_all() -> Result<(), String> {
    imp::close_all()
}

/// Where the page's player box is (CSS px of the window); the video is drawn there. Sent before the open too;
/// after the close it does nothing.
#[tauri::command]
pub fn native_player_set_rect(player: PlayerId, rect: CssRect) -> Result<(), String> {
    imp::set_rect(player, rect)
}

/// Sets any of: pause, volume (mpv's scale, 0–100, as `volume` in the state event), mute, playback rate and
/// how the picture fills the box (`fit` at first). What is missing stays. Volume, mute and fit are kept for the player's
/// opens; pause and rate apply only while it is open.
#[tauri::command]
pub fn native_player_set(
    player: PlayerId,
    paused: Option<bool>,
    volume: Option<f64>,
    muted: Option<bool>,
    rate: Option<f64>,
    fit: Option<Fit>,
) -> Result<(), String> {
    imp::set(player, paused, volume, muted, rate, fit)
}

/// The sound enhancer's settings (`None`: off). Kept for the player's opens; applied at once if it plays.
#[tauri::command]
pub fn native_player_set_audio(player: PlayerId, audio: Option<AudioShape>) -> Result<(), String> {
    imp::set_audio(player, audio)
}

/// Changes the quality preference (as in `native_player_open`). A live stream changes from the next segment; finite media
/// is loaded again at the same second (`audio_only_height` is for live only).
#[tauri::command]
pub fn native_player_set_quality(
    player: PlayerId,
    preference: Option<u32>,
    audio_only_height: Option<u32>,
) -> Result<(), String> {
    imp::set_quality(player, preference, audio_only_height)
}

/// Restarts playback at the frame captured at `wall_ms` (Unix ms); before the live window, from the recording.
#[tauri::command]
pub fn native_player_seek_wall(player: PlayerId, wall_ms: i64) -> Result<(), String> {
    imp::seek_wall(player, wall_ms)
}

/// Restarts playback a few seconds behind the live edge.
#[tauri::command]
pub fn native_player_go_live(player: PlayerId) -> Result<(), String> {
    imp::go_live(player)
}

/// Replaces the recording URL used by later seeks (`None` drops it).
#[tauri::command]
pub fn native_player_set_recording(player: PlayerId, url: Option<String>) -> Result<(), String> {
    imp::set_recording(player, url)
}

#[cfg(not(target_os = "linux"))]
mod other {
    use super::{CssRect, Fit, LoopRange, PlayerId};

    const LINUX_ONLY: &str = "native player is Linux-only";

    pub fn open(
        _player: PlayerId,
        _url: String,
        _low_latency: bool,
        _preference: Option<u32>,
        _audio_only: Option<u32>,
        _recording_url: Option<String>,
    ) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn open_file(
        _player: PlayerId,
        _url: String,
        _start_s: f64,
        _preference: Option<u32>,
        _volume: f64,
        _muted: bool,
        _rate: f64,
    ) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn seek(_player: PlayerId, _seconds: f64) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_loop(_player: PlayerId, _range: LoopRange) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn close(_player: PlayerId) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn close_all() -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_rect(_player: PlayerId, _rect: CssRect) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set(
        _player: PlayerId,
        _paused: Option<bool>,
        _volume: Option<f64>,
        _muted: Option<bool>,
        _rate: Option<f64>,
        _fit: Option<Fit>,
    ) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_audio(
        _player: PlayerId,
        _audio: Option<super::AudioShape>,
    ) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_quality(
        _player: PlayerId,
        _preference: Option<u32>,
        _audio_only: Option<u32>,
    ) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn seek_wall(_player: PlayerId, _wall_ms: i64) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn go_live(_player: PlayerId) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_recording(_player: PlayerId, _url: Option<String>) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
}

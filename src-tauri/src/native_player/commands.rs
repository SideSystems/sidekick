//! The native player's Tauri API: commands the page calls (the `native-player://…` events it listens to
//! are in `player.rs`). On Linux they call into `player.rs`; elsewhere they fail with "native player
//! is Linux-only".

use super::surface::CssRect;

#[cfg(target_os = "linux")]
pub use super::audio_filter::AudioShape;
/// Off Linux the command takes the same shape and ignores it.
#[cfg(not(target_os = "linux"))]
pub type AudioShape = serde_json::Value;

#[cfg(target_os = "linux")]
use super::player as imp;
#[cfg(not(target_os = "linux"))]
use other as imp;

/// Starts playing the live master playlist `url` a few seconds behind the live edge, replacing whatever played.
/// `preference`: a variant height, `None` for automatic. `audio_only_height`: audio-only mode (the lowest variant at
/// least this tall). `recording_url`: the broadcast's recording, for seeks before the live window.
#[tauri::command]
pub fn native_player_open(
    url: String,
    low_latency: bool,
    preference: Option<u32>,
    audio_only_height: Option<u32>,
    recording_url: Option<String>,
) -> Result<(), String> {
    imp::open(
        url,
        low_latency,
        preference,
        audio_only_height,
        recording_url,
    )
}

/// Stops playback and the loader. The core stays (idle) for the next open.
#[tauri::command]
pub fn native_player_close() -> Result<(), String> {
    imp::close()
}

/// Where the page's player box is (CSS px of the window); the video is drawn there.
#[tauri::command]
pub fn native_player_set_rect(rect: CssRect) -> Result<(), String> {
    imp::set_rect(rect)
}

/// Sets any of: pause, volume (mpv's scale, 0–100, as `volume` in the state event), mute and playback rate.
#[tauri::command]
pub fn native_player_set(
    paused: Option<bool>,
    volume: Option<f64>,
    muted: Option<bool>,
    rate: Option<f64>,
) -> Result<(), String> {
    imp::set(paused, volume, muted, rate)
}

/// The sound enhancer's settings (`None`: off). Kept for later opens; applied at once if a stream plays.
#[tauri::command]
pub fn native_player_set_audio(audio: Option<AudioShape>) -> Result<(), String> {
    imp::set_audio(audio)
}

/// Changes the quality preference (as in `native_player_open`); applies from the next segment.
#[tauri::command]
pub fn native_player_set_quality(
    preference: Option<u32>,
    audio_only_height: Option<u32>,
) -> Result<(), String> {
    imp::set_quality(preference, audio_only_height)
}

/// Restarts playback at the frame captured at `wall_ms` (Unix ms); before the live window, from the recording.
#[tauri::command]
pub fn native_player_seek_wall(wall_ms: i64) -> Result<(), String> {
    imp::seek_wall(wall_ms)
}

/// Restarts playback a few seconds behind the live edge.
#[tauri::command]
pub fn native_player_go_live() -> Result<(), String> {
    imp::go_live()
}

/// Replaces the recording URL used by later seeks (`None` drops it).
#[tauri::command]
pub fn native_player_set_recording(url: Option<String>) -> Result<(), String> {
    imp::set_recording(url)
}

#[cfg(not(target_os = "linux"))]
mod other {
    use super::CssRect;

    const LINUX_ONLY: &str = "native player is Linux-only";

    pub fn open(
        _url: String,
        _low_latency: bool,
        _preference: Option<u32>,
        _audio_only: Option<u32>,
        _recording_url: Option<String>,
    ) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn close() -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_rect(_rect: CssRect) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set(
        _paused: Option<bool>,
        _volume: Option<f64>,
        _muted: Option<bool>,
        _rate: Option<f64>,
    ) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_audio(_audio: Option<super::AudioShape>) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_quality(_preference: Option<u32>, _audio_only: Option<u32>) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn seek_wall(_wall_ms: i64) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn go_live() -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
    pub fn set_recording(_url: Option<String>) -> Result<(), String> {
        Err(LINUX_ONLY.into())
    }
}

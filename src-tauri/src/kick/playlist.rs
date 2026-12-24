//! HLS master playlist (UNDOCUMENTED source: `playback_url` of the web API).

use tauri::State;

use crate::error::{AppError, AppResult};
use crate::AppState;

pub(super) const PLAYLIST_HOST_SUFFIX: &str = ".live-video.net";
pub(super) const PLAYLIST_PATH_PREFIX: &str = "/api/video/v1/";
pub(super) const MAX_PLAYLIST_BYTES: usize = 512 * 1024;

/// Recordings (the native player's DVR before the live window) play from the IVS recording folder
/// on Kick's CDN: `https://stream.kick.com/<...>/media/hls/master.m3u8` and its variants
/// (see `parsePlaybackSource` in channelMedia.ts).
pub(crate) const RECORDING_HOST: &str = "stream.kick.com";

pub(super) const RECORDING_PATH_PART: &str = "/media/hls/";

/// Kick streams are served by AWS IVS. Variant playlists and segments allow
/// CORS, but the master playlist does not, so only it is fetched natively.
/// Twitch refuses the webview's Origin on its master (Usher) and variant playlists, so both come through here too.
pub(crate) fn validate_playlist_url(raw: &str) -> AppResult<reqwest::Url> {
    let url = reqwest::Url::parse(raw).map_err(|_| AppError::invalid_request("invalid playlist URL"))?;
    let host = url.host_str().unwrap_or("");
    let path = url.path();
    let allowed = (host.ends_with(PLAYLIST_HOST_SUFFIX) && path.starts_with(PLAYLIST_PATH_PREFIX))
        || (host == crate::twitch::USHER_HOST && path.starts_with(crate::twitch::USHER_PATH_PREFIX))
        || (host.ends_with(crate::twitch::VARIANT_HOST_SUFFIX) && path.starts_with(crate::twitch::VARIANT_PATH_PREFIX))
        || (host == RECORDING_HOST && path.contains(RECORDING_PATH_PART));
    let ok = url.scheme() == "https" && allowed && url.port().is_none() && url.username().is_empty() && path.ends_with(".m3u8");
    if ok {
        Ok(url)
    } else {
        Err(AppError::invalid_request("playlist URL is not an allowed stream host"))
    }
}

/// Kick's signed manifest of a recording. It allows CORS for some origins, but not for `tauri://localhost` (Linux, macOS).
/// Not in [`validate_playlist_url`]: the native player's live loader shares that one, and must go without this
/// manifest, whose variants are on a host it does not load from.
pub(crate) fn is_signed_recording(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some("web.kick.com")
        && url.port().is_none()
        && url.username().is_empty()
        && url.path() == "/api/v1/stream/manifest.m3u8"
}

#[tauri::command]
pub async fn fetch_master_playlist(state: State<'_, AppState>, url: String) -> AppResult<String> {
    let url = match reqwest::Url::parse(&url) {
        Ok(parsed) if is_signed_recording(&parsed) => parsed,
        _ => validate_playlist_url(&url)?,
    };
    let response = state.http.get(url).send().await?;
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let bytes = response.bytes().await?;
    if bytes.len() > MAX_PLAYLIST_BYTES {
        return Err(AppError::InvalidResponse { message: "playlist is too large".into() });
    }
    let text = String::from_utf8(bytes.to_vec()).map_err(|_| AppError::InvalidResponse { message: "playlist is not UTF-8".into() })?;
    if !text.starts_with("#EXTM3U") {
        return Err(AppError::InvalidResponse { message: "not an HLS playlist".into() });
    }
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn twitch_playlists_are_allowed_only_on_twitch_hosts() {
        use super::validate_playlist_url as ok;
        assert!(ok("https://usher.ttvnw.net/api/channel/hls/x.m3u8?sig=a").is_ok());
        assert!(ok("https://euc11.playlist.ttvnw.net/v1/playlist/abc.m3u8").is_ok());
        assert!(ok("https://video-weaver.fra05.hls.ttvnw.net/v1/playlist/abc.m3u8").is_ok());
        assert!(ok("https://x.ttvnw.net/other/abc.m3u8").is_err());
        assert!(ok("https://abc.live-video.net/api/video/v1/x.m3u8").is_ok());
        assert!(ok("https://evil.ttvnw.net.example.com/api/channel/hls/x.m3u8").is_err());
        assert!(ok("https://usher.ttvnw.net/other/x.m3u8").is_err());
        assert!(ok("http://usher.ttvnw.net/api/channel/hls/x.m3u8").is_err());
        assert!(ok("https://euc11.playlist.ttvnw.net/v1/playlist/abc.ts").is_err());
    }

    #[test]
    fn kick_recordings_are_allowed_only_from_their_hls_folder() {
        use super::validate_playlist_url as ok;
        let folder = "https://stream.kick.com/3c81249a5ce0/ivs/v1/196233775518/ABo1nG5GypZM/2026/11/29/12/11/weoI3Awk3tLN";
        assert!(ok(&format!("{folder}/media/hls/master.m3u8")).is_ok());
        assert!(ok(&format!("{folder}/media/hls/1080p60/playlist.m3u8")).is_ok());
        assert!(ok(&format!("{folder}/media/thumbnails/x.m3u8")).is_err());
        assert!(ok(&format!("{folder}/media/hls/0.ts")).is_err());
        assert!(ok("https://evil.stream.kick.com/a/media/hls/master.m3u8").is_err());
        assert!(ok("https://stream.kick.com.evil.com/a/media/hls/master.m3u8").is_err());
        assert!(ok("http://stream.kick.com/a/media/hls/master.m3u8").is_err());
    }

    #[test]
    fn signed_recording_manifests_are_fetched_but_are_no_stream_url() {
        use super::{is_signed_recording, validate_playlist_url};
        let ok = |raw: &str| is_signed_recording(&reqwest::Url::parse(raw).unwrap());
        let signed = "https://web.kick.com/api/v1/stream/manifest.m3u8?init=abc";
        assert!(ok(signed));
        // The native player goes without it: its variants are on another host.
        assert!(validate_playlist_url(signed).is_err());
        assert!(!ok("http://web.kick.com/api/v1/stream/manifest.m3u8"));
        assert!(!ok("https://web.kick.com:8443/api/v1/stream/manifest.m3u8"));
        assert!(!ok("https://user@web.kick.com/api/v1/stream/manifest.m3u8"));
        assert!(!ok("https://web.kick.com/api/v1/stream/other.m3u8"));
        assert!(!ok("https://web.kick.com.evil.com/api/v1/stream/manifest.m3u8"));
    }

    #[test]
    fn playlist_urls_are_restricted_to_ivs() {
        let ok = "https://fa723fc1b171.us-west-2.playback.live-video.net/api/video/v1/us-west-2.1.channel.x.m3u8?token=t";
        assert!(validate_playlist_url(ok).is_ok());
        assert!(validate_playlist_url("http://a.playback.live-video.net/api/video/v1/x.m3u8").is_err());
        assert!(validate_playlist_url("https://live-video.net.evil.com/api/video/v1/x.m3u8").is_err());
        assert!(validate_playlist_url("https://a.live-video.net/other/x.m3u8").is_err());
        assert!(validate_playlist_url("https://a.live-video.net:8443/api/video/v1/x.m3u8").is_err());
    }
}

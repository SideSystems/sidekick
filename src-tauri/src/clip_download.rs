//! Saves a Kick clip to the Downloads folder. A clip is one HLS media playlist of byte ranges of a few `.ts` files on clips.kick.com;
//! the ranges are fetched in order and joined into one MPEG-TS file that VLC and Windows Movies & TV open.

use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
#[cfg(not(windows))]
use tauri::Manager;

use crate::error::{AppError, AppResult};
use crate::remux::remux;
use crate::AppState;

const CLIP_HOST: &str = "clips.kick.com";
const MAX_PLAYLIST_BYTES: usize = 512 * 1024;
const MAX_CLIP_BYTES: usize = 1024 * 1024 * 1024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

/// What the clip is saved as.
#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ClipFormat {
    /// The clip as Kick serves it.
    Ts,
    Mp4,
    /// Just the sound.
    M4a,
}

impl ClipFormat {
    fn extension(self) -> &'static str {
        match self {
            ClipFormat::Ts => "ts",
            ClipFormat::Mp4 => "mp4",
            ClipFormat::M4a => "m4a",
        }
    }
}

#[derive(Clone, Serialize)]
struct Progress {
    done: usize,
    total: usize,
}

/// One media segment: a file next to the playlist and, when the playlist says so, which bytes of it.
#[derive(Debug, PartialEq)]
struct Segment {
    uri: String,
    range: Option<(u64, u64)>,
}

/// The segments of a media playlist. A `#EXT-X-BYTERANGE` without `@offset` continues after the previous range of the same file.
fn parse_segments(playlist: &str) -> Vec<Segment> {
    let mut segments = Vec::new();
    let mut pending: Option<(u64, Option<u64>)> = None;
    let mut ends: HashMap<&str, u64> = HashMap::new();
    for line in playlist.lines().map(str::trim) {
        if let Some(rest) = line.strip_prefix("#EXT-X-BYTERANGE:") {
            let (length, offset) = match rest.split_once('@') {
                Some((length, offset)) => (length.parse().ok(), offset.parse().ok()),
                None => (rest.parse().ok(), None),
            };
            pending = length.map(|length| (length, offset));
        } else if !line.is_empty() && !line.starts_with('#') {
            let range = pending.take().map(|(length, offset)| {
                let start = offset.or_else(|| ends.get(line).copied()).unwrap_or(0);
                ends.insert(line, start + length);
                (start, start + length - 1)
            });
            segments.push(Segment { uri: line.to_string(), range });
        }
    }
    segments
}

/// A file name that is safe on Windows: no reserved characters, no trailing dots or spaces, at most 100 characters.
fn safe_file_name(title: &str) -> String {
    let cleaned: String = title.chars().map(|c| if c.is_control() || "\\/:*?\"<>|".contains(c) { ' ' } else { c }).collect();
    let cleaned: String = cleaned.trim().chars().take(100).collect();
    let cleaned = cleaned.trim_end_matches(['.', ' ']);
    if cleaned.is_empty() { "clip".into() } else { cleaned.into() }
}

/// `name.ext`, or `name (2).ext`… when that exists already.
fn free_path(dir: &std::path::Path, name: &str, extension: &str) -> PathBuf {
    let first = dir.join(format!("{name}.{extension}"));
    if !first.exists() {
        return first;
    }
    (2..)
        .map(|n| dir.join(format!("{name} ({n}).{extension}")))
        .find(|path| !path.exists())
        .expect("an endless range has a free name")
}

#[cfg(windows)]
fn downloads_dir(_app: &AppHandle) -> AppResult<PathBuf> {
    let home = std::env::var_os("USERPROFILE").ok_or_else(|| AppError::invalid_request("no user profile folder"))?;
    let dir = PathBuf::from(home).join("Downloads");
    std::fs::create_dir_all(&dir).map_err(|e| AppError::Storage { message: e.to_string() })?;
    Ok(dir)
}

/// Asks the platform for the user's download folder, since on Linux it follows the XDG user dirs rather than `~/Downloads`.
#[cfg(not(windows))]
fn downloads_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app.path().download_dir().map_err(|e| AppError::Storage { message: e.to_string() })?;
    std::fs::create_dir_all(&dir).map_err(|e| AppError::Storage { message: e.to_string() })?;
    Ok(dir)
}

/// Downloads the clip and returns the path of the saved file. `clip-download-progress` events count the segments fetched.
#[tauri::command]
pub async fn download_clip(app: AppHandle, state: State<'_, AppState>, url: String, title: String, format: ClipFormat) -> AppResult<String> {
    let base = reqwest::Url::parse(&url).map_err(|_| AppError::invalid_request("invalid clip URL"))?;
    if base.scheme() != "https" || base.host_str() != Some(CLIP_HOST) || !base.path().ends_with(".m3u8") {
        return Err(AppError::invalid_request("not a Kick clip playlist"));
    }

    let response = state.http.get(base.clone()).timeout(REQUEST_TIMEOUT).send().await?;
    if !response.status().is_success() {
        return Err(AppError::Http { status: response.status().as_u16(), detail: None });
    }
    let playlist = response.bytes().await?;
    if playlist.len() > MAX_PLAYLIST_BYTES {
        return Err(AppError::InvalidResponse { message: "playlist is too large".into() });
    }
    let segments = parse_segments(&String::from_utf8_lossy(&playlist));
    if segments.is_empty() {
        return Err(AppError::InvalidResponse { message: "the clip has no video".into() });
    }

    let mut video: Vec<u8> = Vec::new();
    let total = segments.len();
    for (done, segment) in segments.into_iter().enumerate() {
        let part_url = base.join(&segment.uri).map_err(|_| AppError::InvalidResponse { message: "bad segment URL".into() })?;
        if part_url.host_str() != Some(CLIP_HOST) {
            return Err(AppError::InvalidResponse { message: "segment is on another host".into() });
        }
        let mut request = state.http.get(part_url).timeout(REQUEST_TIMEOUT);
        if let Some((start, end)) = segment.range {
            request = request.header("Range", format!("bytes={start}-{end}"));
        }
        let response = request.send().await?;
        if !response.status().is_success() {
            return Err(AppError::Http { status: response.status().as_u16(), detail: None });
        }
        video.extend_from_slice(&response.bytes().await?);
        if video.len() > MAX_CLIP_BYTES {
            return Err(AppError::InvalidResponse { message: "the clip is too large".into() });
        }
        let _ = app.emit("clip-download-progress", Progress { done: done + 1, total });
    }

    if !matches!(format, ClipFormat::Ts) {
        let audio_only = matches!(format, ClipFormat::M4a);
        video = tauri::async_runtime::spawn_blocking(move || remux(&video, audio_only))
            .await
            .map_err(|e| AppError::InvalidResponse { message: e.to_string() })?
            .map_err(|message| AppError::InvalidResponse { message })?;
    }

    let path = free_path(&downloads_dir(&app)?, &safe_file_name(&title), format.extension());
    std::fs::write(&path, video).map_err(|e| AppError::Storage { message: e.to_string() })?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn byte_ranges_continue_after_the_previous_range_of_the_same_file() {
        let playlist = "#EXTM3U\n#EXT-X-BYTERANGE:100@50\n#EXTINF:4,\na.ts\n#EXT-X-BYTERANGE:30\n#EXTINF:4,\na.ts\n#EXTINF:4,\nb.ts\n#EXT-X-ENDLIST\n";
        assert_eq!(
            parse_segments(playlist),
            vec![
                Segment { uri: "a.ts".into(), range: Some((50, 149)) },
                Segment { uri: "a.ts".into(), range: Some((150, 179)) },
                Segment { uri: "b.ts".into(), range: None },
            ]
        );
    }

    #[test]
    fn file_names_lose_reserved_characters() {
        assert_eq!(safe_file_name("a/b:c?"), "a b c");
        assert_eq!(safe_file_name("..."), "clip");
    }
}

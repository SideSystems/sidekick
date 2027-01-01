//! Medal.tv clips linked in chat. Medal refuses requests with a web page's `Origin`, so the native layer asks (UNDOCUMENTED, anonymous).
//! The video is the one Medal gives other sites for previews (its pages' `og:video`): `contentUrl` is often only a "sign in" placeholder.

use std::time::Duration;

use serde::Serialize;
use serde_json::Value;
use tauri::State;
use url::Url;

use crate::error::{AppError, AppResult};
use crate::AppState;

pub const CDN_HOST: &str = "cdn.medal.tv";
const TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Serialize)]
pub struct MedalClip {
    /// What Medal says about the clip.
    content: Value,
    /// Its mp4, signed for a few hours.
    video: String,
}

/// 5 to 40 letters, digits, `-` and `_`.
pub fn is_id(id: &str) -> bool {
    (5..=40).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// A clip's mp4 on Medal's CDN, and not the placeholder shown instead of one.
fn is_video(url: &Url) -> bool {
    url.scheme() == "https" && url.host_str() == Some(CDN_HOST) && url.path().ends_with(".mp4") && !url.path().contains("privacy-protected")
}

/// One clip by its Medal id, or `None` when there is no such clip (or it is private).
#[tauri::command]
pub async fn medal_clip(state: State<'_, AppState>, id: String) -> AppResult<Option<MedalClip>> {
    if !is_id(&id) {
        return Err(AppError::invalid_request("not a Medal clip id"));
    }
    let address = format!("https://medal.tv/api/content/{id}");
    let get = |url: String| state.http.get(url).header("Accept", "application/json").timeout(TIMEOUT).send();
    // The second one redirects to the video. Only its address is wanted: the body is dropped unread.
    let (content, video) = tokio::try_join!(get(address.clone()), get(format!("{address}/socialVideoUrl")))?;
    for status in [content.status(), video.status()] {
        if matches!(status.as_u16(), 400 | 403 | 404 | 410) {
            return Ok(None);
        }
        if !status.is_success() {
            return Err(AppError::Http { status: status.as_u16(), detail: None });
        }
    }
    if !is_video(video.url()) {
        return Ok(None);
    }
    let video = video.url().to_string();
    Ok(Some(MedalClip { content: content.json().await?, video }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_medal_ids_are_asked_for() {
        assert!(is_id("2WRj40tpY_EU9"));
        assert!(is_id("37rMeFpryCC-9"));
        assert!(!is_id("abc"));
        assert!(!is_id("2WRj40tpY/../x"));
        assert!(!is_id("2WRj40tpY?x=1"));
    }

    #[test]
    fn only_videos_on_medals_cdn_are_played() {
        let ok = |url: &str| is_video(&Url::parse(url).unwrap());
        assert!(ok("https://cdn.medal.tv/source/1/a.mp4?auth=exp=1~hmac=b&t=social"));
        assert!(!ok("https://cdn.medal.tv/assets/video/privacy-protected-guest-1080p.90f87c48.mp4"));
        assert!(!ok("https://medal.tv/api/content/2WRj40tpY_EU9/socialVideoUrl"));
        assert!(!ok("https://cdn.medal.tv.evil.com/a.mp4"));
    }
}

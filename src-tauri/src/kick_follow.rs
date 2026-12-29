//! Follow and unfollow on Kick (UNDOCUMENTED API), sent from a hidden kick.com window.
//!
//! Since early December 2026 kick.com guards `/api/v2/channels/*/follow` (every method) with Kasada: its own bundle calls
//! `KPSDK.configure([{ method: "*", path: "/api/v2/channels/*/follow" }, …])`, and a request without the `x-kpsdk-*` headers
//! that Kasada's script adds gets 429 within about 120 ms, however long one waits. Those headers can only come from Kasada's
//! script running in a real page, so the request goes out from kick.com itself: a hidden InPrivate window signed in with the
//! stored website session (like the kick.com page window), whose init script waits for Kasada and then calls `fetch`, which
//! Kasada has wrapped. The status comes back in the page title (never the token). The window has no IPC and closes after.

use std::sync::Mutex;
use std::time::Duration;

use percent_encoding::utf8_percent_encode;
use serde::Deserialize;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};
use tokio::sync::{oneshot, Mutex as AsyncMutex};

use crate::error::{AppError, AppResult};
use crate::web_session::{is_slug, unauthorized_error, COOKIE_VALUE, SESSION_COOKIE};
use crate::{secrets, AppState};

pub const FOLLOW_WINDOW: &str = "kick-follow";
const TITLE_PREFIX: &str = "sidekick-follow:";
/// A kick.com page without a video player: it only has to mount kick.com's Kasada component.
const PAGE_URL: &str = "https://kick.com/browse";
const FOLLOW_TIMEOUT: Duration = Duration::from_secs(25);

/// One follow at a time: the window has one label.
static SENDING: AsyncMutex<()> = AsyncMutex::const_new(());

pub fn is_follow_window(label: &str) -> bool {
    label == FOLLOW_WINDOW
}

/// The hidden window stays on kick.com.
pub fn is_follow_url(url: &Url) -> bool {
    url.as_str() == "about:blank" || (url.scheme() == "https" && url.host_str() == Some("kick.com"))
}

/// Runs on kick.com only. Waits for Kasada (its `kpsdk-ready`, or a moment after `KPSDK` appears), then sends the request the
/// way kick.com's own customFetch does, and puts `{status, kpsdk}` in the title. `kpsdk` says whether Kasada was there, for the log.
fn follow_script(slug: &str, method: &str) -> String {
    let path = serde_json::to_string(&format!("/api/v2/channels/{slug}/follow")).expect("a string serializes");
    let method = serde_json::to_string(method).expect("a string serializes");
    format!(
        r#"(() => {{
  if (location.hostname !== "kick.com") return;
  let ready = false;
  document.addEventListener("kpsdk-ready", () => {{ ready = true; }});
  const report = (result) => {{ document.title = "{TITLE_PREFIX}" + JSON.stringify(result); }};
  const started = Date.now();
  let seenAt = 0;
  const send = async () => {{
    const cookie = document.cookie.split("; ").find((c) => c.startsWith("{SESSION_COOKIE}="));
    const token = cookie ? decodeURIComponent(cookie.slice({cookie_len})) : "";
    try {{
      const response = await fetch("https://kick.com" + {path}, {{
        method: {method},
        credentials: "include",
        cache: "no-cache",
        headers: {{ Accept: "application/json", "x-app-platform": "web", Authorization: "Bearer " + token }},
      }});
      report({{ status: response.status, kpsdk: !!window.KPSDK }});
    }} catch (e) {{
      report({{ status: 0, kpsdk: !!window.KPSDK }});
    }}
  }};
  const wait = () => {{
    if (window.KPSDK && !seenAt) seenAt = Date.now();
    if (ready || (seenAt && Date.now() - seenAt > 2500) || Date.now() - started > 15000) return void send();
    setTimeout(wait, 150);
  }};
  wait();
}})();"#,
        cookie_len = SESSION_COOKIE.len() + 1,
    )
}

#[derive(Deserialize)]
struct Outcome {
    status: u16,
    kpsdk: bool,
}

/// Follows (`following`) or unfollows the channel on the signed-in Kick account.
#[tauri::command]
pub async fn kick_set_follow(app: AppHandle, slug: String, following: bool) -> AppResult<()> {
    if !is_slug(&slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    let token = secrets::web_session()?.ok_or(AppError::WebSessionRequired)?;
    let _turn = SENDING.lock().await;
    if let Some(old) = app.get_webview_window(FOLLOW_WINDOW) {
        let _ = old.close();
    }
    let method = if following { "POST" } else { "DELETE" };
    let (sender, receiver) = oneshot::channel::<Outcome>();
    let sender = Mutex::new(Some(sender));
    let failed = |e: tauri::Error| AppError::Network { message: format!("could not open kick.com: {e}") };
    let blank = Url::parse("about:blank").expect("static URL is valid");
    let window = WebviewWindowBuilder::new(&app, FOLLOW_WINDOW, WebviewUrl::External(blank))
        .title("kick.com — SideKick")
        .visible(false)
        .focused(false)
        .skip_taskbar(true)
        .incognito(true)
        .initialization_script(follow_script(&slug, method))
        .additional_browser_args(&crate::browser::browser_args())
        .on_document_title_changed(move |_window, title| {
            let Some(json) = title.strip_prefix(TITLE_PREFIX) else { return };
            if let Ok(outcome) = serde_json::from_str::<Outcome>(json) {
                if let Some(sender) = sender.lock().ok().and_then(|mut s| s.take()) {
                    let _ = sender.send(outcome);
                }
            }
        })
        .build()
        .map_err(failed)?;
    let value = utf8_percent_encode(&token, COOKIE_VALUE).to_string();
    let cookie = tauri::webview::Cookie::build((SESSION_COOKIE, value)).domain("kick.com").path("/").secure(true).build();
    let started = window.set_cookie(cookie).and_then(|()| window.navigate(Url::parse(PAGE_URL).expect("static URL is valid")));
    let outcome = match started {
        Ok(()) => tokio::time::timeout(FOLLOW_TIMEOUT, receiver).await.ok().and_then(Result::ok),
        Err(e) => {
            let _ = window.close();
            return Err(failed(e));
        }
    };
    let _ = window.close();

    let Some(Outcome { status, kpsdk }) = outcome else {
        log::warn!("kick_set_follow {method} {slug}: kick.com did not answer in time");
        return Err(AppError::Network { message: "kick.com did not answer in time".into() });
    };
    let line = format!("kick_set_follow {method} {slug} -> {status} (kpsdk: {kpsdk})");
    match status {
        200..=299 => {
            log::info!("{line}");
            Ok(())
        }
        401 => {
            log::warn!("{line}");
            Err(unauthorized_error(&app.state::<AppState>().http, &token, &line).await?)
        }
        _ => {
            log::warn!("{line}");
            match status {
                0 => Err(AppError::Network { message: "the request from kick.com failed".into() }),
                429 => Err(AppError::RateLimited { retry_after_secs: None }),
                status => Err(AppError::Http { status, detail: None }),
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follow_window_stays_on_kick() {
        let ok = |s: &str| is_follow_url(&Url::parse(s).unwrap());
        assert!(ok("https://kick.com/browse"));
        assert!(ok("about:blank"));
        assert!(!ok("https://evil.com/"));
        assert!(!ok("http://kick.com/"));
        assert!(!ok("https://web.kick.com.evil.com/"));
    }

    #[test]
    fn script_embeds_the_path_as_a_string() {
        let script = follow_script("some-channel", "DELETE");
        assert!(script.contains(r#""/api/v2/channels/some-channel/follow""#));
        assert!(script.contains(r#"method: "DELETE""#));
        assert!(script.contains("cookie.slice(14)"));
    }
}

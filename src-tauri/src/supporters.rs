//! SideKick Supporters: calls to `server/api/supporters/[route].js`. They go through Rust because the Kick and Twitch tokens never
//! reach the web view. The server decides everything: who supports, what they own and what they may wear.

use reqwest::Method;
use serde_json::{json, Value};
use tauri::{AppHandle, State};
use url::Url;

use crate::error::{AppError, AppResult};
use crate::partners::{send_to, server_url};
use crate::{auth, twitch, AppState};

async fn send(state: &AppState, method: Method, route: &str, body: Option<Value>) -> AppResult<Value> {
    Ok(send_to(state, method, server_url(&format!("supporters/{route}"))?, body).await?.unwrap_or(Value::Null))
}

/// Only Stripe's own page may open: the address comes from the server.
fn is_stripe_portal(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| url.scheme() == "https" && url.host_str() == Some("billing.stripe.com"))
}

/// Everybody's looks, public. An error (not an empty list) without a server, so the app keeps the list it saved.
#[tauri::command]
pub async fn supporters_list(state: State<'_, AppState>) -> AppResult<Value> {
    Ok(state.http.get(server_url("supporters/list")?).send().await?.error_for_status()?.json().await?)
}

/// The people who agreed to be named as supporters, public.
#[tauri::command]
pub async fn supporters_thanks(state: State<'_, AppState>) -> AppResult<Value> {
    Ok(state.http.get(server_url("supporters/thanks")?).send().await?.error_for_status()?.json().await?)
}

#[tauri::command]
pub async fn supporters_me(state: State<'_, AppState>) -> AppResult<Value> {
    send(&state, Method::GET, "me", None).await
}

/// Saves the look and the switches; only what is sent changes.
#[tauri::command]
pub async fn supporters_look(state: State<'_, AppState>, changes: Value) -> AppResult<()> {
    send(&state, Method::POST, "look", Some(changes)).await.map(drop)
}

/// The one free piece at the start.
#[tauri::command]
pub async fn supporters_choose(state: State<'_, AppState>, id: String) -> AppResult<()> {
    send(&state, Method::POST, "choose", Some(json!({ "id": id }))).await.map(drop)
}

/// Time towards the daily box: "still here", with nothing about what is watched. `start`: the app has just begun to count.
#[tauri::command]
pub async fn supporters_beat(state: State<'_, AppState>, start: bool) -> AppResult<Value> {
    send(&state, Method::POST, "beat", Some(json!({ "start": start }))).await
}

/// Opens one daily box. The server draws the piece.
#[tauri::command]
pub async fn supporters_open(state: State<'_, AppState>) -> AppResult<Value> {
    send(&state, Method::POST, "open", None).await
}

/// Connects the Twitch account signed in to the app. The server asks Twitch whose token it is.
#[tauri::command]
pub async fn supporters_link_twitch(state: State<'_, AppState>) -> AppResult<Value> {
    let session = twitch::twitch_chat_token(state.clone()).await?.ok_or_else(|| AppError::invalid_request("not signed in to Twitch"))?;
    send(&state, Method::POST, "link", Some(json!({ "twitchToken": session["token"] }))).await
}

#[tauri::command]
pub async fn supporters_unlink_twitch(state: State<'_, AppState>) -> AppResult<()> {
    send(&state, Method::POST, "unlink", None).await.map(drop)
}

/// Opens Stripe's page to cancel, change the card or download receipts in the browser.
#[tauri::command]
pub async fn supporters_portal(app: AppHandle, state: State<'_, AppState>, lang: String) -> AppResult<()> {
    let answer = send(&state, Method::POST, "portal", Some(json!({ "lang": lang }))).await?;
    let url = answer["url"].as_str().filter(|url| is_stripe_portal(url));
    let url = url.ok_or_else(|| AppError::invalid_request("the server sent no payment page"))?;
    auth::open_in_browser(&app, url.to_owned())
}

#[cfg(test)]
mod tests {
    use super::is_stripe_portal;

    #[test]
    fn only_stripes_own_page_opens() {
        assert!(is_stripe_portal("https://billing.stripe.com/p/session/x"));
        for url in ["http://billing.stripe.com/x", "https://billing.stripe.com.evil.test/x", "https://evil.test/billing.stripe.com", "file:///x", ""] {
            assert!(!is_stripe_portal(url), "{url}");
        }
    }
}

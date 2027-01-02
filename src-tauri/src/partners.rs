//! SideKick Partners: calls to `server/api/partners/[route].js` on the same Vercel project as the token proxy.
//! They go through Rust because the Kick access token never reaches the web view; the server checks whose token it is.

use std::sync::Mutex;
use std::time::Duration;

use reqwest::{Method, StatusCode};
use serde_json::Value;
use tauri::{AppHandle, State};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use url::Url;

use crate::auth;
use crate::error::{AppError, AppResult};
use crate::AppState;

/// Sign in with Discord lands here; registered verbatim in the Discord application and sent by the server
/// (server/api/partners/[route].js). Its own port, so it never collides with a Kick sign-in on 51735.
const DISCORD_PORT: u16 = 51736;
const DISCORD_REDIRECT: &str = "http://localhost:51736/discord";
const DISCORD_TIMEOUT: Duration = Duration::from_secs(5 * 60);
/// Cancels the Discord sign-in still waiting when a new one starts.
static DISCORD_CANCEL: Mutex<Option<oneshot::Sender<()>>> = Mutex::new(None);

/// `.../api/token` -> `.../api/<path>`.
fn api_url(proxy: &str, path: &str) -> Option<String> {
    proxy.strip_suffix("/token").map(|base| format!("{base}/{path}"))
}

/// An address on the SideKick server; an error in a build without one.
pub(crate) fn server_url(path: &str) -> AppResult<String> {
    option_env!("KICK_AUTH_PROXY")
        .and_then(|proxy| api_url(proxy, path))
        .ok_or_else(|| AppError::invalid_request("the SideKick server is not configured in this build"))
}

/// A debug build that asks server/testing/dashboard-server.js. Only this computer, so the user's token never leaves it.
pub(crate) const LOCAL_SERVER: bool = cfg!(debug_assertions) && option_env!("SIDEKICK_LOCAL_PARTNERS").is_some();

/// The server takes no larger picture.
const MAX_PICTURE_BYTES: u64 = 1024 * 1024;

/// The name the server gave a picture: 36 characters of a UUID and the type.
fn is_picture_id(id: &str) -> bool {
    id.split_once('.').is_some_and(|(name, kind)| {
        name.len() == 36
            && name.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f' | b'-'))
            && matches!(kind, "png" | "jpg")
    })
}

fn picture_id(id: String) -> AppResult<String> {
    if is_picture_id(&id) {
        Ok(id)
    } else {
        Err(AppError::invalid_request("not a picture"))
    }
}

fn url(route: &str) -> AppResult<String> {
    if LOCAL_SERVER {
        return Ok(format!("http://127.0.0.1:4599/api/partners/{route}"));
    }
    server_url(&format!("partners/{route}"))
}

async fn send(state: &AppState, method: Method, route: &str, body: Option<Value>) -> AppResult<Option<Value>> {
    send_to(state, method, url(route)?, body).await
}

/// A call with the user's token. 401 signs the token out; 409 carries the reason in `detail` (e.g. `code_missing`).
pub(crate) async fn send_to(
    state: &AppState,
    method: Method,
    endpoint: String,
    body: Option<Value>,
) -> AppResult<Option<Value>> {
    let token = state.auth.user_token(&state.http).await?.ok_or(AppError::Unauthorized)?;
    let mut request = state.http.request(method, endpoint).bearer_auth(token);
    if let Some(body) = body {
        request = request.json(&body);
    }
    let response = request.send().await?;
    let status = response.status();
    if status == StatusCode::UNAUTHORIZED {
        state.auth.invalidate(true).await;
        return Err(AppError::Unauthorized);
    }
    if status == StatusCode::NO_CONTENT {
        return Ok(None);
    }
    if !status.is_success() {
        let detail = response.json::<Value>().await.ok().and_then(|v| v["error"].as_str().map(str::to_owned));
        return Err(AppError::Http { status: status.as_u16(), detail });
    }
    Ok(Some(response.json().await?))
}

async fn send_value(state: &AppState, method: Method, route: &str, body: Option<Value>) -> AppResult<Value> {
    Ok(send(state, method, route, body).await?.unwrap_or(Value::Null))
}

/// Approved partners, public. An error (not an empty list) without a server, so the app keeps the list it saved.
#[tauri::command]
pub async fn partners_list(state: State<'_, AppState>) -> AppResult<Value> {
    Ok(state.http.get(url("list")?).send().await?.error_for_status()?.json().await?)
}

/// SideKick Dev / Staff / Community Manager chat badges, public. Errors without a server so the app keeps its disk cache.
#[tauri::command]
pub async fn badges_list(state: State<'_, AppState>) -> AppResult<Value> {
    Ok(state.http.get(server_url("badges")?).send().await?.error_for_status()?.json().await?)
}

/// Helper for authenticated calls to `/api/badges` (POST/PUT/DELETE).
async fn send_badges(state: &AppState, method: Method, body: Value) -> AppResult<Option<Value>> {
    send_to(state, method, server_url("badges")?, Some(body)).await
}

/// Lets the signed-in user hide or show one of their own SideKick chat badges globally (`dev`, `staff`, `cm`, `partner`).
#[tauri::command]
pub async fn badges_set_visibility(state: State<'_, AppState>, role: String, hidden: bool) -> AppResult<()> {
    if !matches!(role.as_str(), "dev" | "staff" | "cm" | "partner") {
        return Err(AppError::invalid_request("unknown badge role"));
    }
    send_badges(&state, Method::POST, serde_json::json!({ "role": role, "hidden": hidden })).await.map(drop)
}

/// Admin-only: grants or updates a SideKick badge (`dev`, `staff`, `cm`) for a Kick or Twitch user.
#[tauri::command]
pub async fn badges_admin_grant(
    state: State<'_, AppState>,
    platform: String,
    user_id: String,
    username: Option<String>,
    role: String,
    label: Option<String>,
) -> AppResult<Value> {
    if !matches!(platform.as_str(), "kick" | "twitch") {
        return Err(AppError::invalid_request("unknown platform"));
    }
    if !matches!(role.as_str(), "dev" | "staff" | "cm") {
        return Err(AppError::invalid_request("unknown badge role"));
    }
    if user_id.is_empty() || !user_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(AppError::invalid_request("user id must be numeric"));
    }
    let body = serde_json::json!({
        "platform": platform,
        "userId": user_id,
        "username": username,
        "role": role,
        "label": label,
    });
    Ok(send_badges(&state, Method::PUT, body).await?.unwrap_or(Value::Null))
}

/// Admin-only: removes a SideKick badge (`dev`, `staff`, `cm`) from a Kick or Twitch user.
#[tauri::command]
pub async fn badges_admin_revoke(state: State<'_, AppState>, platform: String, user_id: String, role: String) -> AppResult<()> {
    if !matches!(platform.as_str(), "kick" | "twitch") {
        return Err(AppError::invalid_request("unknown platform"));
    }
    if !matches!(role.as_str(), "dev" | "staff" | "cm") {
        return Err(AppError::invalid_request("unknown badge role"));
    }
    if user_id.is_empty() || !user_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(AppError::invalid_request("user id must be numeric"));
    }
    let body = serde_json::json!({ "platform": platform, "userId": user_id, "role": role });
    send_badges(&state, Method::DELETE, body).await.map(drop)
}

#[tauri::command]
pub async fn partners_me(state: State<'_, AppState>) -> AppResult<Value> {
    send_value(&state, Method::GET, "me", None).await
}

#[tauri::command]
pub async fn partners_apply(state: State<'_, AppState>) -> AppResult<Value> {
    send_value(&state, Method::POST, "apply", None).await
}

#[tauri::command]
pub async fn partners_pending(state: State<'_, AppState>) -> AppResult<Value> {
    send_value(&state, Method::GET, "pending", None).await
}

#[tauri::command]
pub async fn partners_decide(state: State<'_, AppState>, kick_user_id: u64, status: String) -> AppResult<()> {
    let body = serde_json::json!({ "kickUserId": kick_user_id, "status": status });
    send(&state, Method::POST, "decide", Some(body)).await.map(drop)
}

/// The blocks an approved partner put on their channel, or null. Public.
#[tauri::command]
pub async fn partners_layout(state: State<'_, AppState>, kick_user_id: u64) -> AppResult<Value> {
    let endpoint = url(&format!("layout?id={kick_user_id}"))?;
    Ok(state.http.get(endpoint).send().await?.error_for_status()?.json().await?)
}

/// What the Streamer Dashboard edits; only for the partner and the people they let in.
#[tauri::command]
pub async fn partners_dashboard(state: State<'_, AppState>, kick_user_id: u64) -> AppResult<Value> {
    send_value(&state, Method::GET, &format!("dashboard?id={kick_user_id}"), None).await
}

/// 409 `changed` when somebody published since the version the body says it started from.
#[tauri::command]
pub async fn partners_layout_save(state: State<'_, AppState>, body: Value) -> AppResult<Value> {
    send_value(&state, Method::POST, "layout-save", Some(body)).await
}

/// Admin-only: takes a partner's blocks and Blerp name away.
#[tauri::command]
pub async fn partners_layout_reset(state: State<'_, AppState>, kick_user_id: u64) -> AppResult<()> {
    let body = serde_json::json!({ "kickUserId": kick_user_id });
    send(&state, Method::POST, "layout-reset", Some(body)).await.map(drop)
}

/// Uploads a partner's own icon or picture, already made small by the page. `data` is base64.
#[tauri::command]
pub async fn partners_media(state: State<'_, AppState>, partner_id: u64, kind: String, data: String) -> AppResult<Value> {
    let body = serde_json::json!({ "partnerId": partner_id, "kind": kind, "data": data });
    send_value(&state, Method::POST, "media", Some(body)).await
}

/// The file of a partner's picture. The token goes along only for one that waits for approval (`waiting`), which the partner, their
/// editors and admins may see.
#[tauri::command]
pub async fn partners_media_file(state: State<'_, AppState>, id: String, waiting: bool) -> AppResult<tauri::ipc::Response> {
    let mut request = state.http.get(url("media-file")?).query(&[("id", picture_id(id)?)]);
    if waiting {
        request = request.bearer_auth(state.auth.user_token(&state.http).await?.ok_or(AppError::Unauthorized)?);
    }
    let response = request.send().await?;
    if response.status() != StatusCode::OK {
        return Err(AppError::Http { status: response.status().as_u16(), detail: None });
    }
    if response.content_length().is_some_and(|size| size > MAX_PICTURE_BYTES) {
        return Err(AppError::InvalidResponse { message: "the picture is too large".into() });
    }
    Ok(tauri::ipc::Response::new(response.bytes().await?.to_vec()))
}

#[tauri::command]
pub async fn partners_media_remove(state: State<'_, AppState>, partner_id: u64, id: String) -> AppResult<()> {
    let body = serde_json::json!({ "partnerId": partner_id, "id": picture_id(id)? });
    send(&state, Method::POST, "media-remove", Some(body)).await.map(drop)
}

/// Admin-only: partners' pictures that wait and those viewers see now.
#[tauri::command]
pub async fn partners_media_pending(state: State<'_, AppState>) -> AppResult<Value> {
    send_value(&state, Method::GET, "media-pending", None).await
}

/// Admin-only: `approved` or `rejected`. The server checks both.
#[tauri::command]
pub async fn partners_media_decide(state: State<'_, AppState>, id: String, status: String) -> AppResult<()> {
    let body = serde_json::json!({ "id": picture_id(id)?, "status": status });
    send(&state, Method::POST, "media-decide", Some(body)).await.map(drop)
}

/// The Kick user behind a name, for the partner to confirm before letting them edit.
#[tauri::command]
pub async fn partners_editor_find(state: State<'_, AppState>, slug: String) -> AppResult<Value> {
    if !crate::web_session::is_slug(&slug) {
        return Err(AppError::invalid_request("not a channel slug"));
    }
    send_value(&state, Method::GET, &format!("editor-find?slug={slug}"), None).await
}

#[tauri::command]
pub async fn partners_editor_add(state: State<'_, AppState>, kick_user_id: u64) -> AppResult<Value> {
    send_value(&state, Method::POST, "editor-add", Some(serde_json::json!({ "kickUserId": kick_user_id }))).await
}

/// The partner removes anybody, an editor themselves.
#[tauri::command]
pub async fn partners_editor_remove(state: State<'_, AppState>, partner_id: u64, kick_user_id: u64) -> AppResult<()> {
    let body = serde_json::json!({ "partnerId": partner_id, "kickUserId": kick_user_id });
    send(&state, Method::POST, "editor-remove", Some(body)).await.map(drop)
}

#[tauri::command]
pub async fn partners_discord_start(state: State<'_, AppState>, discord_id: String) -> AppResult<Value> {
    send_value(&state, Method::POST, "discord-start", Some(serde_json::json!({ "discordId": discord_id }))).await
}

#[tauri::command]
pub async fn partners_discord_verify(state: State<'_, AppState>) -> AppResult<Value> {
    send_value(&state, Method::POST, "discord-verify", None).await
}

#[tauri::command]
pub async fn partners_discord_remove(state: State<'_, AppState>) -> AppResult<()> {
    send(&state, Method::POST, "discord-remove", None).await.map(drop)
}

/// Sign in with Discord (scope `identify`): the browser goes to Discord, the code comes back to a loopback listener and goes to
/// the server, which asks Discord whose account it is and connects it. Returns `{ id, username, avatarUrl }`.
#[tauri::command]
pub async fn partners_discord_oauth(app: AppHandle, state: State<'_, AppState>, client_id: String) -> AppResult<Value> {
    if client_id.is_empty() || !client_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err(AppError::invalid_request("bad Discord client id"));
    }
    let (cancel_tx, cancel_rx) = oneshot::channel();
    let previous = DISCORD_CANCEL.lock().expect("lock poisoned").replace(cancel_tx);
    if let Some(previous) = previous {
        let _ = previous.send(());
        // Let the previous attempt release the port.
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let listener = TcpListener::bind(("127.0.0.1", DISCORD_PORT)).await.map_err(|e| AppError::AuthFailed {
        message: format!("could not listen on port {DISCORD_PORT}: {e}"),
    })?;
    let csrf_state = auth::random_urlsafe(24);
    let mut url = Url::parse("https://discord.com/oauth2/authorize").expect("static URL is valid");
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", &client_id)
        .append_pair("redirect_uri", DISCORD_REDIRECT)
        .append_pair("scope", "identify")
        .append_pair("state", &csrf_state);
    auth::open_in_browser(&app, url.into())?;
    let outcome = tokio::select! {
        code = auth::wait_for_redirect(
            listener,
            &csrf_state,
            "/discord",
            "Discord connected. You can close this tab and return to SideKick.",
            "Connecting Discord failed. Return to SideKick and try again.",
        ) => code,
        _ = cancel_rx => Err(AppError::AuthCancelled),
        _ = tokio::time::sleep(DISCORD_TIMEOUT) => Err(AppError::AuthTimeout),
    };
    auth::focus_main_window(&app);
    let code = outcome?;
    send_value(&state, Method::POST, "discord-oauth", Some(serde_json::json!({ "code": code }))).await
}

#[cfg(test)]
mod tests {
    use super::{api_url, is_picture_id};

    #[test]
    fn only_the_servers_own_names_are_pictures() {
        assert!(is_picture_id("0b9c2d1e-1111-4222-8333-444455556666.png"));
        for id in ["", "x.png", "../../../../../../../../../../../me.png", "0b9c2d1e-1111-4222-8333-444455556666.svg"] {
            assert!(!is_picture_id(id), "{id}");
        }
    }

    #[test]
    fn api_url_replaces_the_token_route() {
        assert_eq!(
            api_url("https://x.vercel.app/api/token", "partners/list").as_deref(),
            Some("https://x.vercel.app/api/partners/list")
        );
        assert_eq!(api_url("https://x.vercel.app/api/other", "badges"), None);
    }
}

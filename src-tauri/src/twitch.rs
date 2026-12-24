//! Twitch: the playlist hosts the native playlist fetch allows (the playback token comes from the webview), sign-in and Helix.

use serde_json::{json, Value};
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::AppState;

pub const USHER_HOST: &str = "usher.ttvnw.net";
pub const USHER_PATH_PREFIX: &str = "/api/channel/hls/";
/// Variant playlists come from `*.playlist.ttvnw.net`, in some regions from `video-weaver.*.hls.ttvnw.net`.
pub const VARIANT_HOST_SUFFIX: &str = ".ttvnw.net";
pub const VARIANT_PATH_PREFIX: &str = "/v1/playlist/";

pub fn valid_login(login: &str) -> bool {
    !login.is_empty() && login.len() <= 25 && login.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

/// A channel key as the webview uses them: a Kick slug, or `twitch:<login>`.
pub fn is_channel_key(value: &str) -> bool {
    crate::web_session::is_slug(value) || value.strip_prefix("twitch:").is_some_and(valid_login)
}

// ---------------------------------------------------------------------------
// Sign-in: OAuth device code flow, public client (no secret). The refresh token lives in Credential Manager, the access token
// only in this process; the webview gets it only for chat (IRC needs it in the socket).
// ---------------------------------------------------------------------------

const ID_BASE: &str = "https://id.twitch.tv/oauth2";
const HELIX_BASE: &str = "https://api.twitch.tv/helix";
const SCOPES: &str = "user:read:follows chat:read chat:edit user:read:emotes user:manage:chat_color";

#[derive(Clone, serde::Serialize)]
pub struct TwitchUser {
    login: String,
    user_id: String,
    /// What this sign-in allows; one from an older version lacks the scopes added since.
    scopes: Vec<String>,
}

#[derive(Clone)]
struct Session {
    access_token: String,
    user: TwitchUser,
}

static SESSION: std::sync::Mutex<Option<Session>> = std::sync::Mutex::new(None);

fn session() -> Option<Session> {
    SESSION.lock().ok().and_then(|s| s.clone())
}

fn set_session(value: Option<Session>) {
    if let Ok(mut s) = SESSION.lock() {
        *s = value;
    }
}

fn client_id() -> AppResult<&'static str> {
    option_env!("TWITCH_CLIENT_ID").filter(|v| !v.is_empty()).ok_or(AppError::NotConfigured)
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct DeviceStart {
    device_code: String,
    user_code: String,
    verification_uri: String,
    expires_in: u64,
    interval: u64,
}

/// What a device-token poll answered.
#[derive(Debug, PartialEq)]
enum PollAnswer {
    Pending,
    Tokens { access: String, refresh: String },
}

fn poll_answer(status: u16, body: &Value) -> AppResult<PollAnswer> {
    if let (Some(access), Some(refresh)) = (body["access_token"].as_str(), body["refresh_token"].as_str()) {
        return Ok(PollAnswer::Tokens { access: access.into(), refresh: refresh.into() });
    }
    match body["message"].as_str() {
        Some("authorization_pending") | Some("slow_down") => Ok(PollAnswer::Pending),
        Some("expired_token") | Some("invalid device code") => Err(AppError::AuthTimeout),
        Some("access_denied") => Err(AppError::AuthCancelled),
        other => Err(AppError::AuthFailed { message: format!("{status}: {}", other.unwrap_or("no message")) }),
    }
}

async fn token_request(state: &AppState, form: &[(&str, &str)]) -> AppResult<(u16, Value)> {
    let response = state.http.post(format!("{ID_BASE}/token")).form(form).send().await?;
    let status = response.status().as_u16();
    let body = response.json::<Value>().await.unwrap_or(Value::Null);
    Ok((status, body))
}

/// Who the access token belongs to (`/validate`); None when Twitch no longer accepts it.
async fn validate(state: &AppState, access: &str) -> AppResult<Option<TwitchUser>> {
    let response = state.http.get(format!("{ID_BASE}/validate")).header("Authorization", format!("OAuth {access}")).send().await?;
    if response.status().as_u16() == 401 {
        return Ok(None);
    }
    let body = response.json::<Value>().await?;
    match (body["login"].as_str(), body["user_id"].as_str()) {
        (Some(login), Some(user_id)) => {
            let scopes = body["scopes"].as_array().into_iter().flatten().filter_map(|s| s.as_str().map(String::from)).collect();
            Ok(Some(TwitchUser { login: login.into(), user_id: user_id.into(), scopes }))
        }
        _ => Err(AppError::InvalidResponse { message: "validate without login".into() }),
    }
}

async fn start_session(state: &AppState, access: String, refresh: &str) -> AppResult<Option<TwitchUser>> {
    crate::secrets::save_twitch_refresh_token(refresh)?;
    let Some(user) = validate(state, &access).await? else { return Ok(None) };
    set_session(Some(Session { access_token: access, user: user.clone() }));
    Ok(Some(user))
}

#[tauri::command]
pub async fn twitch_device_start(state: State<'_, AppState>) -> AppResult<DeviceStart> {
    let response = state.http.post(format!("{ID_BASE}/device")).form(&[("client_id", client_id()?), ("scopes", SCOPES)]).send().await?;
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    response.json::<DeviceStart>().await.map_err(|e| AppError::InvalidResponse { message: e.without_url().to_string() })
}

/// One poll of the device sign-in: None while the user has not confirmed the code yet.
#[tauri::command]
pub async fn twitch_device_poll(state: State<'_, AppState>, device_code: String) -> AppResult<Option<TwitchUser>> {
    let form = [
        ("client_id", client_id()?),
        ("scopes", SCOPES),
        ("device_code", device_code.as_str()),
        ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
    ];
    let (status, body) = token_request(&state, &form).await?;
    match poll_answer(status, &body)? {
        PollAnswer::Pending => Ok(None),
        PollAnswer::Tokens { access, refresh } => start_session(&state, access, &refresh).await,
    }
}

/// One refresh at a time: Twitch refresh tokens of public clients are single-use, so a second concurrent one would fail and sign out.
static REFRESHING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// A new access token from the stored refresh token. `stale` is the token that was refused: if another call already replaced it,
/// that session is used. The current session stays until Twitch answers, so a network error does not sign anyone out.
async fn refresh(state: &AppState, stale: Option<&str>) -> AppResult<Option<TwitchUser>> {
    let _one = REFRESHING.lock().await;
    if let Some(s) = session() {
        if Some(s.access_token.as_str()) != stale {
            return Ok(Some(s.user));
        }
    }
    let Some(stored) = crate::secrets::twitch_refresh_token()? else { return Ok(None) };
    let form = [("client_id", client_id()?), ("grant_type", "refresh_token"), ("refresh_token", stored.as_str())];
    let (status, body) = token_request(state, &form).await?;
    match (body["access_token"].as_str(), body["refresh_token"].as_str()) {
        (Some(access), Some(refresh)) => start_session(state, access.into(), refresh).await,
        // Revoked or expired for good: forget it. A network error above keeps it for the next start.
        _ if status == 400 || status == 401 => {
            crate::secrets::clear_twitch_refresh_token()?;
            set_session(None);
            Ok(None)
        }
        _ => Err(AppError::Http { status, detail: body["message"].as_str().map(String::from) }),
    }
}

/// The signed-in Twitch user, restoring the session from the stored refresh token on first call.
#[tauri::command]
pub async fn twitch_session(state: State<'_, AppState>) -> AppResult<Option<TwitchUser>> {
    if let Some(s) = session() {
        return Ok(Some(s.user));
    }
    refresh(&state, None).await
}

#[tauri::command]
pub async fn twitch_sign_out(app: tauri::AppHandle, window: tauri::WebviewWindow, state: State<'_, AppState>) -> AppResult<()> {
    if let Some(s) = session() {
        let form = [("client_id", client_id()?), ("token", s.access_token.as_str())];
        let _ = state.http.post(format!("{ID_BASE}/revoke")).form(&form).send().await;
    }
    set_session(None);
    crate::twitch_web::sign_out(&app, &window).await;
    crate::secrets::clear_twitch_refresh_token()
}

/// For the chat socket (IRC wants `PASS oauth:<token>`). None when signed out. The token is checked first (it expires after
/// hours, and IRC only says "Login authentication failed"), and refreshed when Twitch no longer takes it.
#[tauri::command]
pub async fn twitch_chat_token(state: State<'_, AppState>) -> AppResult<Option<Value>> {
    let current = match session() {
        Some(s) => s,
        None => match refresh(&state, None).await? {
            Some(_) => session().ok_or(AppError::Unauthorized)?,
            None => return Ok(None),
        },
    };
    let s = if validate(&state, &current.access_token).await?.is_some() {
        current
    } else {
        match refresh(&state, Some(&current.access_token)).await? {
            Some(_) => session().ok_or(AppError::Unauthorized)?,
            None => return Ok(None),
        }
    };
    Ok(Some(json!({ "login": s.user.login, "token": s.access_token })))
}

fn valid_helix_path(path: &str) -> bool {
    path.starts_with('/') && !path.contains("..") && path[1..].bytes().all(|b| b.is_ascii_lowercase() || b == b'/' || b == b'_')
}

/// A Helix GET as the signed-in user.
#[tauri::command]
pub async fn twitch_helix(state: State<'_, AppState>, path: String, query: Vec<(String, String)>) -> AppResult<Value> {
    if !valid_helix_path(&path) {
        return Err(AppError::invalid_request("not a Helix path"));
    }
    let response = helix_request(&state, reqwest::Method::GET, &path, &query).await?;
    response.json::<Value>().await.map_err(|e| AppError::InvalidResponse { message: e.without_url().to_string() })
}

/// One of Twitch's colour names (`hot_pink`) or `#RRGGBB`.
fn valid_color(color: &str) -> bool {
    match color.strip_prefix('#') {
        Some(hex) => hex.len() == 6 && hex.bytes().all(|b| b.is_ascii_hexdigit()),
        None => !color.is_empty() && color.len() <= 20 && color.bytes().all(|b| b.is_ascii_lowercase() || b == b'_'),
    }
}

/// Changes the colour of the signed-in user's name in Twitch chat.
#[tauri::command]
pub async fn twitch_set_color(state: State<'_, AppState>, color: String) -> AppResult<()> {
    if !valid_color(&color) {
        return Err(AppError::invalid_request("not a chat color"));
    }
    let user = session().ok_or(AppError::Unauthorized)?.user;
    // Helix answers a missing scope with 401, which would look like an expired session and sign the user out.
    if !user.scopes.iter().any(|s| s == "user:manage:chat_color") {
        return Err(AppError::Http { status: 403, detail: None });
    }
    helix_request(&state, reqwest::Method::PUT, "/chat/color", &[("user_id".into(), user.user_id), ("color".into(), color)]).await?;
    Ok(())
}

/// A Helix request as the signed-in user. A 401 refreshes once; when that fails too, the session is gone (`unauthorized`).
async fn helix_request(state: &AppState, method: reqwest::Method, path: &str, query: &[(String, String)]) -> AppResult<reqwest::Response> {
    for attempt in 0..2 {
        // No session in memory but a stored refresh token (an earlier refresh hit a network error): try it before giving up.
        let s = match session() {
            Some(s) => s,
            None => match refresh(state, None).await? {
                Some(_) => session().ok_or(AppError::Unauthorized)?,
                None => return Err(AppError::Unauthorized),
            },
        };
        let response = state
            .http
            .request(method.clone(), format!("{HELIX_BASE}{path}"))
            .query(query)
            .header("Client-Id", client_id()?)
            .bearer_auth(&s.access_token)
            .send()
            .await?;
        let status = response.status().as_u16();
        if status == 401 && attempt == 0 {
            if refresh(state, Some(&s.access_token)).await?.is_none() {
                return Err(AppError::Unauthorized);
            }
            continue;
        }
        if status == 401 {
            set_session(None);
            return Err(AppError::Unauthorized);
        }
        if !(200..300).contains(&status) {
            return Err(AppError::Http { status, detail: None });
        }
        return Ok(response);
    }
    Err(AppError::Unauthorized)
}

// ---------------------------------------------------------------------------
// Past broadcasts: Usher's VOD master and the CDN that holds the recordings send CORS headers for twitch.tv only, so hls.js
// loads them through here. Only a Usher VOD master is fetched first; after it, the Twitch CDN hosts that master named.
// ---------------------------------------------------------------------------

const MAX_VOD_PART_BYTES: usize = 64 * 1024 * 1024;
const VOD_HOST_SUFFIXES: [&str; 3] = [".cloudfront.net", ".ttvnw.net", ".twitch.tv"];

/// Hosts named by a VOD master fetched in this session.
static VOD_HOSTS: std::sync::Mutex<std::collections::BTreeSet<String>> = std::sync::Mutex::new(std::collections::BTreeSet::new());

/// `https://usher.ttvnw.net/vod/<digits>.m3u8`.
pub(crate) fn is_vod_master(url: &reqwest::Url) -> bool {
    let id = url.path().strip_prefix("/vod/").and_then(|rest| rest.strip_suffix(".m3u8"));
    url.scheme() == "https" && url.host_str() == Some(USHER_HOST) && id.is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
}

/// The hosts of the variant playlists a master names, if they are Twitch's CDN.
fn hosts_in_master(text: &str) -> Vec<String> {
    text.lines()
        .filter(|line| line.starts_with("https://"))
        .filter_map(|line| reqwest::Url::parse(line.trim()).ok()?.host_str().map(str::to_ascii_lowercase))
        .filter(|host| VOD_HOST_SUFFIXES.iter().any(|suffix| host.ends_with(suffix)))
        .collect()
}

/// A playlist or segment on a host a VOD master named.
fn is_vod_part(url: &reqwest::Url, hosts: &std::collections::BTreeSet<String>) -> bool {
    let path = url.path().to_ascii_lowercase();
    url.scheme() == "https"
        && url.host_str().is_some_and(|host| hosts.contains(&host.to_ascii_lowercase()))
        && !path.contains("..")
        && [".m3u8", ".ts", ".mp4", ".m4s"].iter().any(|ext| path.ends_with(ext))
}

/// The bytes of a past broadcast's master, playlist or segment, for hls.js.
#[tauri::command]
pub async fn twitch_vod_fetch(state: State<'_, AppState>, url: String) -> AppResult<tauri::ipc::Response> {
    let refused = || AppError::invalid_request("not a Twitch recording");
    let url = reqwest::Url::parse(&url).map_err(|_| refused())?;
    let master = is_vod_master(&url);
    if !master && !VOD_HOSTS.lock().map(|hosts| is_vod_part(&url, &hosts)).unwrap_or(false) {
        return Err(refused());
    }
    let response = state.http.get(url).send().await?;
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let bytes = response.bytes().await?;
    if bytes.len() > MAX_VOD_PART_BYTES {
        return Err(AppError::InvalidResponse { message: "recording part is too large".into() });
    }
    if master {
        let text = std::str::from_utf8(&bytes).map_err(|_| AppError::InvalidResponse { message: "playlist is not UTF-8".into() })?;
        if let Ok(mut hosts) = VOD_HOSTS.lock() {
            hosts.extend(hosts_in_master(text));
        }
    }
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_vod_masters_and_their_hosts_are_fetched() {
        let url = |s: &str| reqwest::Url::parse(s).unwrap();
        assert!(is_vod_master(&url("https://usher.ttvnw.net/vod/2955846074.m3u8?sig=a&token=b")));
        assert!(!is_vod_master(&url("https://usher.ttvnw.net/vod/abc.m3u8")));
        assert!(!is_vod_master(&url("https://usher.ttvnw.net/api/channel/hls/x.m3u8")));
        assert!(!is_vod_master(&url("http://usher.ttvnw.net/vod/1.m3u8")));
        let master = "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttps://d2vi6trrdongqn.cloudfront.net/abc/1080p60/index-dvr.m3u8\nhttps://evil.example.com/x.m3u8\n";
        let hosts: std::collections::BTreeSet<String> = hosts_in_master(master).into_iter().collect();
        assert_eq!(hosts.len(), 1);
        assert!(is_vod_part(&url("https://d2vi6trrdongqn.cloudfront.net/abc/1080p60/0.ts"), &hosts));
        assert!(is_vod_part(&url("https://d2vi6trrdongqn.cloudfront.net/abc/1080p60/index-dvr.m3u8"), &hosts));
        assert!(!is_vod_part(&url("https://d2vi6trrdongqn.cloudfront.net/abc/secret.json"), &hosts));
        assert!(!is_vod_part(&url("https://other.cloudfront.net/abc/0.ts"), &hosts));
        assert!(!is_vod_part(&url("https://evil.example.com/x.m3u8"), &hosts));
    }

    #[test]
    fn device_polls_map_twitch_answers() {
        let pending = json!({ "status": 400, "message": "authorization_pending" });
        assert_eq!(poll_answer(400, &pending).unwrap(), PollAnswer::Pending);
        assert!(matches!(poll_answer(400, &json!({ "status": 400, "message": "expired_token" })), Err(AppError::AuthTimeout)));
        assert!(matches!(poll_answer(400, &json!({ "message": "access_denied" })), Err(AppError::AuthCancelled)));
        let ok = json!({ "access_token": "a", "refresh_token": "r", "scope": [] });
        assert_eq!(poll_answer(200, &ok).unwrap(), PollAnswer::Tokens { access: "a".into(), refresh: "r".into() });
    }

    #[test]
    fn helix_paths_are_plain() {
        assert!(valid_helix_path("/channels/followed"));
        assert!(valid_helix_path("/chat/badges/global"));
        assert!(!valid_helix_path("/../oauth2"));
        assert!(!valid_helix_path("https://evil"));
        assert!(!valid_helix_path("/users?id=1"));
    }

    #[test]
    fn colors_are_names_or_hex() {
        assert!(valid_color("hot_pink"));
        assert!(valid_color("#9146FF"));
        assert!(!valid_color("#9146F"));
        assert!(!valid_color("red&user_id=2"));
        assert!(!valid_color(""));
    }

    #[test]
    fn logins_are_twitch_shaped() {
        assert!(valid_login("matysek69"));
        assert!(!valid_login("a-b"));
        assert!(!valid_login("Upper"));
        assert!(!valid_login(""));
        assert!(!valid_login(&"a".repeat(26)));
    }
}

//! Kick OAuth 2.1 (Authorization Code + PKCE) for a desktop app.
//!
//! - The system browser is used for login (RFC 8252), never an embedded WebView.
//! - The redirect lands on a one-shot loopback listener on 127.0.0.1.
//! - Kick currently requires `client_secret` even with PKCE. Release builds therefore
//!   never contain it: token requests go through a small proxy (`KICK_AUTH_PROXY`,
//!   see server/) that adds the secret. A user can still enter their own app
//!   credentials, which are stored in Credential Manager and talk to Kick directly.
//! - Access tokens stay in memory; the refresh token is the only persisted secret.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};
#[cfg(not(target_os = "linux"))]
use tauri_plugin_opener::OpenerExt;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{oneshot, Mutex};
use url::Url;

use crate::error::{AppError, AppResult};
use crate::secrets::{self, AppCredentials};
use crate::AppState;

const AUTHORIZE_URL: &str = "https://id.kick.com/oauth/authorize";
const TOKEN_URL: &str = "https://id.kick.com/oauth/token";
const REVOKE_URL: &str = "https://id.kick.com/oauth/revoke";
/// Token proxy of release builds (holds the client secret). Set at build time.
const PROXY_URL: Option<&str> = option_env!("KICK_AUTH_PROXY");

/// Must be registered verbatim as the redirect URL of the user's Kick app.
/// Kick's docs recommend `localhost` over `127.0.0.1` because of a redirect bug.
pub const REDIRECT_PORT: u16 = 51735;
pub const REDIRECT_URI: &str = "http://localhost:51735/callback";

/// `moderation:ban` is Kick's one moderation permission (ban, timeout, unban for moderators);
/// the Kick app has to have it enabled, and tokens issued before it was added lack it.
const SCOPES: &str = "user:read channel:read chat:write moderation:ban";
const SIGN_IN_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const CALLBACK_READ_TIMEOUT: Duration = Duration::from_secs(5);
/// Refresh slightly before expiry so in-flight requests don't race the deadline.
const EXPIRY_MARGIN: Duration = Duration::from_secs(60);
/// Used when Kick omits `expires_in`; short so we refresh rather than fail.
const FALLBACK_TOKEN_LIFETIME: Duration = Duration::from_secs(15 * 60);

struct AccessToken {
    value: String,
    expires_at: Instant,
}

impl AccessToken {
    fn is_fresh(&self) -> bool {
        Instant::now() + EXPIRY_MARGIN < self.expires_at
    }
}

#[derive(Default)]
struct Tokens {
    user: Option<AccessToken>,
    app: Option<AccessToken>,
}

#[derive(Default)]
pub struct AuthState {
    /// Held across refreshes, which makes concurrent refreshes single-flight.
    tokens: Mutex<Tokens>,
    cancel_sign_in: std::sync::Mutex<Option<oneshot::Sender<()>>>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    refresh_token: Option<String>,
    /// Documented as a string in examples, a number in practice; accept both.
    expires_in: Option<Value>,
}

impl TokenResponse {
    fn lifetime(&self) -> Duration {
        let seconds = match &self.expires_in {
            Some(Value::Number(n)) => n.as_u64(),
            Some(Value::String(s)) => s.parse().ok(),
            _ => None,
        };
        seconds.map(Duration::from_secs).unwrap_or(FALLBACK_TOKEN_LIFETIME)
    }

    fn into_access_token(self) -> (AccessToken, Option<String>) {
        let expires_at = Instant::now() + self.lifetime();
        (AccessToken { value: self.access_token, expires_at }, self.refresh_token)
    }
}

// ---------------------------------------------------------------------------
// Token endpoint calls
// ---------------------------------------------------------------------------

/// Distinguishes a refused request from transient failures.
enum GrantError {
    /// `invalid_grant`: Kick no longer accepts this code or refresh token. Any other refusal (a 403 from bot protection, a
    /// wrong client) says nothing about it.
    Rejected { status: u16, message: String, invalid_grant: bool },
    Other(AppError),
}

impl From<GrantError> for AppError {
    fn from(error: GrantError) -> Self {
        match error {
            GrantError::Rejected { message, .. } => AppError::AuthFailed { message },
            GrantError::Other(error) => error,
        }
    }
}

/// Whether an error body of the token endpoint is OAuth's `invalid_grant` (Kick sends it with HTTP 401).
fn is_invalid_grant(body: &str) -> bool {
    serde_json::from_str::<Value>(body).is_ok_and(|json| json["error"] == "invalid_grant")
}

/// Sends a grant to Kick directly (the app has a client secret) or through the proxy (it does not).
async fn token_grant(
    http: &reqwest::Client,
    credentials: &AppCredentials,
    grant: &[(&str, &str)],
) -> Result<TokenResponse, GrantError> {
    let mut form: Vec<(&str, &str)> = grant.to_vec();
    form.push(("client_id", &credentials.client_id));
    let url = match credentials.client_secret.as_deref() {
        Some(secret) => {
            form.push(("client_secret", secret));
            TOKEN_URL
        }
        None => PROXY_URL.filter(|u| !u.is_empty()).ok_or(GrantError::Other(AppError::NotConfigured))?,
    };
    let response = http
        .post(url)
        .form(&form)
        .send()
        .await
        .map_err(|e| GrantError::Other(e.into()))?;
    let status = response.status();
    if !status.is_success() {
        log::warn!("token endpoint answered HTTP {status}");
    }
    if status.is_success() {
        return response
            .json::<TokenResponse>()
            .await
            .map_err(|e| GrantError::Other(AppError::InvalidResponse { message: e.without_url().to_string() }));
    }
    if status.as_u16() == 429 {
        return Err(GrantError::Other(AppError::RateLimited { retry_after_secs: None }));
    }
    if status.is_client_error() {
        let body = response.text().await.unwrap_or_default();
        let detail: String = body.chars().filter(|c| !c.is_control()).take(200).collect();
        let message = if detail.is_empty() { format!("Kick returned HTTP {status}") } else { detail };
        return Err(GrantError::Rejected { status: status.as_u16(), message, invalid_grant: is_invalid_grant(&body) });
    }
    Err(GrantError::Other(AppError::Http { status: status.as_u16(), detail: None }))
}

async fn refresh_user_token(http: &reqwest::Client, refresh_token: &str) -> Result<AccessToken, GrantError> {
    let credentials = secrets::app_credentials()
        .map_err(GrantError::Other)?
        .ok_or(GrantError::Other(AppError::NotConfigured))?;
    let response = token_grant(http, &credentials, &[("grant_type", "refresh_token"), ("refresh_token", refresh_token)])
    .await?;
    let (access, rotated) = response.into_access_token();
    if let Some(rotated) = rotated {
        secrets::save_refresh_token(&rotated).map_err(GrantError::Other)?;
    }
    Ok(access)
}

async fn fetch_app_token(http: &reqwest::Client, credentials: &AppCredentials) -> AppResult<AccessToken> {
    let response = token_grant(http, credentials, &[("grant_type", "client_credentials")])
    .await?;
    Ok(response.into_access_token().0)
}

// ---------------------------------------------------------------------------
// Token access used by the Kick HTTP layer
// ---------------------------------------------------------------------------

impl AuthState {
    /// Returns a valid user access token, refreshing if needed.
    /// `Ok(None)` means there is no session. Only `invalid_grant` ends the session.
    pub async fn user_token(&self, http: &reqwest::Client) -> AppResult<Option<String>> {
        let mut tokens = self.tokens.lock().await;
        if let Some(token) = tokens.user.as_ref().filter(|t| t.is_fresh()) {
            return Ok(Some(token.value.clone()));
        }
        let Some(refresh_token) = secrets::refresh_token()? else {
            tokens.user = None;
            return Ok(None);
        };
        match refresh_user_token(http, &refresh_token).await {
            Ok(access) => {
                let value = access.value.clone();
                tokens.user = Some(access);
                Ok(Some(value))
            }
            Err(GrantError::Rejected { invalid_grant: true, .. }) => {
                log::warn!("Kick no longer accepts the saved sign-in: signed out");
                tokens.user = None;
                secrets::clear_refresh_token()?;
                Err(AppError::Unauthorized)
            }
            Err(GrantError::Rejected { status, message, .. }) => {
                log::warn!("Kick refused to renew the sign-in (HTTP {status}): keeping it");
                Err(AppError::Http { status, detail: Some(message) })
            }
            Err(GrantError::Other(error)) => Err(error),
        }
    }

    pub async fn app_token(&self, http: &reqwest::Client) -> AppResult<String> {
        let mut tokens = self.tokens.lock().await;
        if let Some(token) = tokens.app.as_ref().filter(|t| t.is_fresh()) {
            return Ok(token.value.clone());
        }
        let credentials = secrets::app_credentials()?.ok_or(AppError::NotConfigured)?;
        let access = fetch_app_token(http, &credentials).await?;
        let value = access.value.clone();
        tokens.app = Some(access);
        Ok(value)
    }

    /// Forget a token the API rejected so the next call refreshes it.
    pub async fn invalidate(&self, user: bool) {
        let mut tokens = self.tokens.lock().await;
        if user {
            tokens.user = None;
        } else {
            tokens.app = None;
        }
    }

    async fn clear(&self) {
        let mut tokens = self.tokens.lock().await;
        *tokens = Tokens::default();
    }
}

// ---------------------------------------------------------------------------
// PKCE + loopback redirect
// ---------------------------------------------------------------------------

pub(crate) fn random_urlsafe(bytes: usize) -> String {
    let mut buffer = vec![0u8; bytes];
    rand::rngs::OsRng.fill_bytes(&mut buffer);
    URL_SAFE_NO_PAD.encode(buffer)
}

fn code_challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

fn authorize_url(client_id: &str, state: &str, challenge: &str) -> String {
    let mut url = Url::parse(AUTHORIZE_URL).expect("static URL is valid");
    url.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", REDIRECT_URI)
        .append_pair("scope", SCOPES)
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("state", state);
    url.into()
}

const PAGE_SUCCESS: &str = "Signed in. You can close this tab and return to SideKick.";
const PAGE_FAILURE: &str = "Sign-in failed. Return to SideKick and try again.";

async fn respond(stream: &mut TcpStream, status: &str, message: &str) {
    let body = format!(
        "<!doctype html><meta charset=utf-8><title>SideKick</title>\
         <body style=\"font:15px system-ui;background:#0b0b0c;color:#e6e6e6;display:grid;place-items:center;height:100vh;margin:0\">\
         <p>{message}</p>"
    );
    let response = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\
         Cache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    // Best effort: the browser tab is cosmetic, the code is what matters.
    let _ = stream.write_all(response.as_bytes()).await;
    let _ = stream.shutdown().await;
}

/// Reads just the request line; we never need headers or a body.
async fn read_request_target(stream: &mut TcpStream) -> Option<String> {
    let mut buffer = [0u8; 4096];
    let mut length = 0;
    let read = async {
        loop {
            let n = stream.read(&mut buffer[length..]).await.ok()?;
            if n == 0 {
                return None;
            }
            length += n;
            if buffer[..length].windows(2).any(|w| w == b"\r\n") || length == buffer.len() {
                return Some(());
            }
        }
    };
    tokio::time::timeout(CALLBACK_READ_TIMEOUT, read).await.ok()??;
    let head = std::str::from_utf8(&buffer[..length]).ok()?;
    let mut parts = head.lines().next()?.split_whitespace();
    match (parts.next(), parts.next()) {
        (Some("GET"), Some(target)) if target.starts_with('/') => Some(target.to_owned()),
        _ => None,
    }
}

/// Accepts connections until one carries our `state`. Requests with a wrong or
/// missing state are answered and ignored, so a stray request can't end the flow.
async fn wait_for_code(listener: TcpListener, expected_state: &str) -> AppResult<String> {
    wait_for_redirect(listener, expected_state, "/callback", PAGE_SUCCESS, PAGE_FAILURE).await
}

/// The loopback half of an authorization-code flow: the first request to `path` with our `state` gives the code.
/// The browser tab shows `success` or `failure`.
pub(crate) async fn wait_for_redirect(
    listener: TcpListener,
    expected_state: &str,
    path: &str,
    success: &str,
    failure: &str,
) -> AppResult<String> {
    loop {
        let (mut stream, _) = listener
            .accept()
            .await
            .map_err(|e| AppError::AuthFailed { message: e.to_string() })?;
        let Some(target) = read_request_target(&mut stream).await else {
            respond(&mut stream, "400 Bad Request", failure).await;
            continue;
        };
        let Ok(url) = Url::parse(&format!("http://localhost{target}")) else {
            respond(&mut stream, "400 Bad Request", failure).await;
            continue;
        };
        if url.path() != path {
            respond(&mut stream, "404 Not Found", "Not found.").await;
            continue;
        }
        let params: HashMap<String, String> = url.query_pairs().into_owned().collect();
        if params.get("state").map(String::as_str) != Some(expected_state) {
            respond(&mut stream, "400 Bad Request", failure).await;
            continue;
        }
        if let Some(error) = params.get("error") {
            respond(&mut stream, "200 OK", failure).await;
            let message = params.get("error_description").unwrap_or(error).clone();
            return Err(AppError::AuthFailed { message });
        }
        match params.get("code") {
            Some(code) if !code.is_empty() => {
                respond(&mut stream, "200 OK", success).await;
                return Ok(code.clone());
            }
            _ => respond(&mut stream, "400 Bad Request", failure).await,
        }
    }
}

pub(crate) fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStatus {
    credentials_configured: bool,
    client_id: Option<String>,
    /// This build ships with its own Kick app, so users only sign in.
    builtin_app: bool,
    /// The user replaced the built-in app (or, without one, entered their own).
    custom_app: bool,
    has_session: bool,
    redirect_uri: &'static str,
}

/// Async so it runs off the main thread: the Secret Service may block on a keyring unlock prompt.
#[tauri::command(async)]
pub fn auth_status() -> AppResult<AuthStatus> {
    let custom_app = secrets::custom_credentials()?.is_some();
    let credentials = secrets::app_credentials()?;
    Ok(AuthStatus {
        credentials_configured: credentials.is_some(),
        client_id: credentials.map(|c| c.client_id),
        builtin_app: secrets::builtin_credentials().is_some(),
        custom_app,
        has_session: secrets::refresh_token()?.is_some(),
        redirect_uri: REDIRECT_URI,
    })
}

/// Restores the persisted session. `Ok(false)` = no (or no longer valid) session.
/// Network failures are returned as errors so the UI can retry instead of signing out.
#[tauri::command]
pub async fn auth_restore(state: State<'_, AppState>) -> AppResult<bool> {
    match state.auth.user_token(&state.http).await {
        Ok(token) => Ok(token.is_some()),
        Err(AppError::Unauthorized) => Ok(false),
        Err(error) => Err(error),
    }
}

/// Fallback sign-in through the system browser (OAuth only, no kick.com session).
#[tauri::command]
pub async fn auth_sign_in_browser(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    let opener = app.clone();
    run_oauth(&app, &state, move |url| open_in_browser(&opener, url), std::future::pending()).await
}

/// Opens a URL in the system browser.
pub(crate) fn open_in_browser(app: &AppHandle, url: String) -> AppResult<()> {
    let failed = |e: &dyn std::fmt::Display| AppError::AuthFailed { message: format!("could not open the browser: {e}") };
    // On Linux `xdg-open` runs with the host environment (`host_env`): with an AppImage's, it would die on the bundled
    // libraries.
    #[cfg(target_os = "linux")]
    {
        let _ = app;
        crate::host_env::xdg_open(url.as_ref()).map_err(|e| failed(&e))
    }
    #[cfg(not(target_os = "linux"))]
    {
        app.opener().open_url(url, None::<&str>).map_err(|e| failed(&e))
    }
}

/// Authorization Code + PKCE. `open` shows the authorize URL somewhere (system
/// browser or the in-app kick.com window); `abort` resolving cancels the flow.
pub async fn run_oauth(
    app: &AppHandle,
    state: &AppState,
    open: impl FnOnce(String) -> AppResult<()>,
    abort: impl std::future::Future<Output = ()>,
) -> AppResult<()> {
    let credentials = secrets::app_credentials()?.ok_or(AppError::NotConfigured)?;
    let (cancel_tx, cancel_rx) = oneshot::channel();
    let previous = state.auth.cancel_sign_in.lock().expect("lock poisoned").replace(cancel_tx);
    if let Some(previous) = previous {
        let _ = previous.send(());
        // Let the previous attempt release the port.
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    let listener = TcpListener::bind(("127.0.0.1", REDIRECT_PORT)).await.map_err(|e| AppError::AuthFailed {
        message: format!("could not listen on port {REDIRECT_PORT}: {e}"),
    })?;
    let verifier = random_urlsafe(32);
    let csrf_state = random_urlsafe(24);
    open(authorize_url(&credentials.client_id, &csrf_state, &code_challenge(&verifier)))?;
    log::info!("sign-in: waiting for the authorization redirect");

    let outcome = tokio::select! {
        code = wait_for_code(listener, &csrf_state) => code,
        _ = cancel_rx => Err(AppError::AuthCancelled),
        _ = abort => Err(AppError::AuthCancelled),
        _ = tokio::time::sleep(SIGN_IN_TIMEOUT) => Err(AppError::AuthTimeout),
    };
    focus_main_window(app);
    let code = outcome.inspect_err(|e| log::warn!("sign-in: no authorization code: {e}"))?;

    let response = token_grant(
        &state.http,
        &credentials,
        &[
            ("grant_type", "authorization_code"),
            ("code", &code),
            ("redirect_uri", REDIRECT_URI),
            ("code_verifier", &verifier),
        ],
    )
    .await?;
    let (access, refresh_token) = response.into_access_token();
    let refresh_token = refresh_token
        .ok_or_else(|| AppError::AuthFailed { message: "Kick did not return a refresh token".into() })?;
    secrets::save_refresh_token(&refresh_token)?;
    log::info!("sign-in: signed in");
    state.auth.tokens.lock().await.user = Some(access);
    Ok(())
}

/// Lets `auth_cancel_sign_in` cancel a sign-in step that runs before
/// `run_oauth` (the Linux browser sign-in's kick.com step), ending any sign-in
/// already running, as `run_oauth` does. The receiver resolves when cancelled.
#[cfg(target_os = "linux")]
pub(crate) fn cancellation(state: &AppState) -> oneshot::Receiver<()> {
    let (cancel_tx, cancel_rx) = oneshot::channel();
    if let Some(previous) = state.auth.cancel_sign_in.lock().expect("lock poisoned").replace(cancel_tx) {
        let _ = previous.send(());
    }
    cancel_rx
}

/// Cancels either sign-in: closing the kick.com window and its popups ends the in-app flow.
#[tauri::command]
pub fn auth_cancel_sign_in(app: AppHandle, state: State<'_, AppState>) {
    if let Some(cancel) = state.auth.cancel_sign_in.lock().expect("lock poisoned").take() {
        let _ = cancel.send(());
    }
    crate::web_session::close_login_windows(&app);
}

#[tauri::command]
pub async fn auth_sign_out(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    if let Some(refresh_token) = secrets::refresh_token()? {
        // Best effort: a failed revoke must not keep the user signed in locally.
        let _ = state
            .http
            .post(REVOKE_URL)
            .query(&[("token", refresh_token.as_str()), ("token_hint_type", "refresh_token")])
            .header("Content-Type", "application/x-www-form-urlencoded")
            .send()
            .await;
    }
    secrets::clear_refresh_token()?;
    secrets::clear_web_session()?;
    crate::web_session::close_kick_page_windows(&app);
    state.auth.clear().await;
    Ok(())
}

fn validate_credential(value: &str, name: &str) -> AppResult<String> {
    let value = value.trim();
    let valid = !value.is_empty() && value.len() <= 256 && value.chars().all(|c| c.is_ascii_graphic());
    if valid {
        Ok(value.to_owned())
    } else {
        Err(AppError::invalid_request(format!("{name} looks invalid")))
    }
}

/// Verifies the credentials with a client-credentials grant before storing them,
/// so typos surface immediately instead of at sign-in.
#[tauri::command]
pub async fn app_credentials_save(state: State<'_, AppState>, client_id: String, client_secret: String) -> AppResult<()> {
    let credentials = AppCredentials {
        client_id: validate_credential(&client_id, "Client ID")?,
        client_secret: Some(validate_credential(&client_secret, "Client secret")?),
    };
    let app_token = fetch_app_token(&state.http, &credentials).await?;
    secrets::save_app_credentials(&credentials)?;
    let mut tokens = state.auth.tokens.lock().await;
    tokens.user = None;
    tokens.app = Some(app_token);
    Ok(())
}

#[tauri::command]
pub async fn app_credentials_clear(app: AppHandle, state: State<'_, AppState>) -> AppResult<()> {
    auth_sign_out(app, state.clone()).await?;
    secrets::clear_app_credentials()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_matches_rfc7636_example() {
        // RFC 7636, Appendix B.
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(code_challenge(verifier), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
    }

    #[test]
    fn only_invalid_grant_means_the_sign_in_is_gone() {
        assert!(is_invalid_grant(r#"{"error":"invalid_grant","error_description":"The refresh token is invalid"}"#));
        assert!(!is_invalid_grant(r#"{"error":"invalid_client"}"#));
        assert!(!is_invalid_grant(r#"{"error":"invalid_request","error_description":"invalid_grant"}"#));
        assert!(!is_invalid_grant("<html>Just a moment...</html>"));
        assert!(!is_invalid_grant(""));
    }

    #[test]
    fn verifier_has_valid_length() {
        let verifier = random_urlsafe(32);
        assert!((43..=128).contains(&verifier.len()));
    }

    #[test]
    fn token_lifetime_accepts_string_or_number() {
        let parse = |json: &str| serde_json::from_str::<TokenResponse>(json).unwrap().lifetime();
        assert_eq!(parse(r#"{"access_token":"a","expires_in":3600}"#), Duration::from_secs(3600));
        assert_eq!(parse(r#"{"access_token":"a","expires_in":"120"}"#), Duration::from_secs(120));
        assert_eq!(parse(r#"{"access_token":"a"}"#), FALLBACK_TOKEN_LIFETIME);
    }
}

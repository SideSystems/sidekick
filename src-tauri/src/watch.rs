//! Watch-time tracking, so watching in the app counts on Kick (daily reward
//! challenges, drops) like watching on kick.com. UNDOCUMENTED, taken from the
//! website's bundle (`useTrackWatchTime`, `useWebSocketConnection`):
//!
//! - `GET https://websockets.kick.com/viewer/v1/token` (public `X-CLIENT-TOKEN`
//!   header, website session as Bearer) returns a short-lived viewer token.
//! - `wss://websockets.kick.com/viewer/v1/connect?token=…`; the page pings every
//!   30 s and sends `channel_handshake` every 15 s while you watch.
//! - Every `interval` seconds of watching (from the global settings, default
//!   120) it sends a `user_event` named `tracking.user.watch.livestream` with
//!   the channel, livestream and VOD ids; the first one right when watching
//!   starts. Paused time doesn't count.
//!
//! All of it runs here: the session token never reaches the WebView. The page
//! only says which channel's live player is playing (`watch_tracking`).

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use tauri::State;
use tokio::sync::oneshot;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;

use crate::error::{AppError, AppResult};
use crate::AppState;

const TOKEN_URL: &str = "https://websockets.kick.com/viewer/v1/token";
const CONNECT_URL: &str = "wss://websockets.kick.com/viewer/v1/connect";
/// Public, shipped in kick.com's page (`NEXT_PUBLIC_WEBSOCKET_CLIENT_TOKEN`).
const CLIENT_TOKEN: &str = "e1393935a959b4020a4491574f6490129f678acdaa92760471263db43487f823";
const SETTINGS_URL: &str = "https://kick.com/api/internal/settings/global";
const WATCH_EVENT: &str = "tracking.user.watch.livestream";
const DEFAULT_INTERVAL: Duration = Duration::from_secs(120);
const PING_EVERY: Duration = Duration::from_secs(30);
const HANDSHAKE_EVERY: Duration = Duration::from_secs(15);
const RETRY_AFTER: Duration = Duration::from_secs(20);
/// Wait briefly before calling kick.com so switching past a channel costs no watch-time requests.
const TRACK_SETTLE: Duration = Duration::from_secs(3);

/// Global watch-event interval from kick.com, cached once per run instead of re-read on every channel.
static WATCH_INTERVAL: tokio::sync::OnceCell<Duration> = tokio::sync::OnceCell::const_new();

/// Watching time per livestream that hasn't earned an event yet, so pausing
/// and resuming carries on where it left off (as the website does).
#[derive(Default)]
struct Progress {
    sent_first: bool,
    watched: Duration,
}

#[derive(Default)]
pub struct WatchState {
    /// The channels being tracked, each with the way to stop it.
    current: Mutex<HashMap<String, oneshot::Sender<()>>>,
    progress: Mutex<HashMap<u64, Progress>>,
}

/// Channels tracked at once: the multistream's four, with room to spare.
const MAX_TRACKED: usize = 8;
/// Cap stored livestream progress entries across long sessions.
const MAX_PROGRESS_ENTRIES: usize = 64;

fn record_elapsed(watch: &WatchState, livestream_id: u64, elapsed: Duration) {
    let mut progress = watch.progress.lock().expect("watch progress");
    if progress.len() >= MAX_PROGRESS_ENTRIES && !progress.contains_key(&livestream_id) {
        if let Some(&evict) = progress.keys().next() {
            progress.remove(&evict);
        }
    }
    let entry = progress.entry(livestream_id).or_default();
    entry.watched += elapsed;
}

struct Stream {
    channel_id: u64,
    livestream_id: u64,
    vod_id: Option<u64>,
}

fn is_slug(value: &str) -> bool {
    (1..=40).contains(&value.len()) && value.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

fn as_id(value: &Value) -> Option<u64> {
    value.as_u64().or_else(|| value.as_str()?.parse().ok())
}

async fn get_json(http: &reqwest::Client, url: &str, bearer: Option<&str>) -> AppResult<Value> {
    let mut builder = http.get(url).header("Accept", "application/json");
    if let Some(token) = bearer {
        builder = builder.bearer_auth(token);
    }
    let response = builder.send().await?;
    if !response.status().is_success() {
        return Err(AppError::Http { status: response.status().as_u16(), detail: None });
    }
    response.json().await.map_err(|e| AppError::InvalidResponse { message: e.to_string() })
}

async fn stream_info(http: &reqwest::Client, slug: &str) -> AppResult<Option<Stream>> {
    let info = get_json(http, &format!("https://kick.com/api/v2/channels/{slug}/info"), None).await?;
    let Some(channel_id) = as_id(&info["id"]) else { return Ok(None) };
    let Some(livestream_id) = as_id(&info["livestream"]["id"]) else { return Ok(None) };
    Ok(Some(Stream { channel_id, livestream_id, vod_id: as_id(&info["livestream"]["vod_id"]) }))
}

async fn watch_interval(http: &reqwest::Client) -> Duration {
    let interval = get_json(http, SETTINGS_URL, None).await.ok().and_then(|v| v["events"][WATCH_EVENT]["interval"].as_u64());
    match interval {
        Some(secs) if (30..=3600).contains(&secs) => Duration::from_secs(secs),
        _ => DEFAULT_INTERVAL,
    }
}

async fn viewer_token(http: &reqwest::Client, session: &str) -> AppResult<String> {
    let response = http
        .get(TOKEN_URL)
        .header("Accept", "application/json")
        .header("X-CLIENT-TOKEN", CLIENT_TOKEN)
        .bearer_auth(session)
        .send()
        .await?;
    if !response.status().is_success() {
        return Err(AppError::Http { status: response.status().as_u16(), detail: None });
    }
    let body: Value = response.json().await.map_err(|e| AppError::InvalidResponse { message: e.to_string() })?;
    body["data"]["token"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| AppError::InvalidResponse { message: "no viewer token".into() })
}

fn message(kind: &str, data: Value) -> Message {
    Message::Text(json!({ "type": kind, "data": data }).to_string().into())
}

/// One connection's worth of tracking. Returns when stopped (`Ok`) or when the
/// connection fails (`Err`, the caller retries).
async fn track_once(
    state: &AppState,
    watch: &WatchState,
    stream: &Stream,
    interval: Duration,
    stop: &mut oneshot::Receiver<()>,
) -> AppResult<()> {
    let session = crate::secrets::web_session()?.ok_or(AppError::WebSessionRequired)?;
    let token = viewer_token(&state.http, &session).await?;
    let mut request = format!("{CONNECT_URL}?token={token}")
        .into_client_request()
        .map_err(|e| AppError::invalid_request(e.to_string()))?;
    let headers = request.headers_mut();
    headers.insert("Origin", "https://kick.com".parse().expect("static header"));
    headers.insert("User-Agent", crate::kick::USER_AGENT.parse().expect("static header"));
    let (socket, _) = tokio_tungstenite::connect_async(request)
        .await
        .map_err(|e| AppError::Network { message: format!("viewer socket: {e}") })?;
    let (mut tx, mut rx) = socket.split();
    let failed = |e: tokio_tungstenite::tungstenite::Error| AppError::Network { message: format!("viewer socket: {e}") };

    let channel = json!({ "message": { "channelId": stream.channel_id.to_string() } });
    let mut event = json!({ "name": WATCH_EVENT, "channel_id": stream.channel_id, "livestream_id": stream.livestream_id });
    if let Some(vod) = stream.vod_id {
        event["vod_id"] = json!(vod);
    }
    let event = json!({ "message": event });

    tx.send(message("channel_handshake", channel.clone())).await.map_err(failed)?;
    let first = {
        let mut progress = watch.progress.lock().expect("watch progress");
        let entry = progress.entry(stream.livestream_id).or_default();
        !std::mem::replace(&mut entry.sent_first, true)
    };
    if first {
        tx.send(message("user_event", event.clone())).await.map_err(failed)?;
        log::debug!("watch: first event for livestream {}", stream.livestream_id);
    }

    let mut ping = tokio::time::interval_at(tokio::time::Instant::now() + PING_EVERY, PING_EVERY);
    let mut handshake = tokio::time::interval_at(tokio::time::Instant::now() + HANDSHAKE_EVERY, HANDSHAKE_EVERY);
    let mut last = Instant::now();
    let initial_remaining = {
        let progress = watch.progress.lock().expect("watch progress");
        let watched = progress.get(&stream.livestream_id).map_or(Duration::ZERO, |p| p.watched);
        interval.saturating_sub(watched)
    };
    let next_event = tokio::time::sleep(initial_remaining);
    tokio::pin!(next_event);
    loop {
        tokio::select! {
            _ = &mut *stop => {
                record_elapsed(watch, stream.livestream_id, last.elapsed());
                let _ = tx.send(message("channel_disconnect", channel.clone())).await;
                let _ = tx.close().await;
                return Ok(());
            }
            _ = ping.tick() => tx.send(Message::Text(json!({ "type": "ping" }).to_string().into())).await.map_err(failed)?,
            _ = handshake.tick() => tx.send(message("channel_handshake", channel.clone())).await.map_err(failed)?,
            _ = &mut next_event => {
                let now = Instant::now();
                let remaining = {
                    let mut progress = watch.progress.lock().expect("watch progress");
                    let entry = progress.entry(stream.livestream_id).or_default();
                    entry.watched += now - last;
                    let due = entry.watched >= interval;
                    if due {
                        entry.watched -= interval;
                    }
                    (due, interval.saturating_sub(entry.watched))
                };
                last = now;
                // At least 1 s apart, as the old per-second tick was: a backlog of watched time drains one event at a time.
                next_event.as_mut().reset(tokio::time::Instant::now() + remaining.1.max(Duration::from_secs(1)));
                if remaining.0 {
                    tx.send(message("user_event", event.clone())).await.map_err(failed)?;
                    log::debug!("watch: event for livestream {}", stream.livestream_id);
                }
            }
            incoming = rx.next() => match incoming {
                Some(Ok(Message::Close(frame))) => {
                    record_elapsed(watch, stream.livestream_id, last.elapsed());
                    return Err(AppError::Network { message: format!("viewer socket closed: {frame:?}") });
                }
                Some(Ok(_)) => {}
                Some(Err(e)) => {
                    record_elapsed(watch, stream.livestream_id, last.elapsed());
                    return Err(failed(e));
                }
                None => {
                    record_elapsed(watch, stream.livestream_id, last.elapsed());
                    return Err(AppError::Network { message: "viewer socket ended".into() });
                }
            },
        }
    }
}

async fn track(state: &AppState, watch: &WatchState, slug: String, mut stop: oneshot::Receiver<()>) {
    tokio::select! {
        _ = &mut stop => return,
        _ = tokio::time::sleep(TRACK_SETTLE) => {}
    }
    let interval = *WATCH_INTERVAL.get_or_init(|| watch_interval(&state.http)).await;
    loop {
        let result = match stream_info(&state.http, &slug).await {
            Ok(Some(stream)) => track_once(state, watch, &stream, interval, &mut stop).await,
            // Offline: nothing to count.
            Ok(None) => return,
            Err(e) => Err(e),
        };
        match result {
            Ok(()) => return,
            // Signed out of kick.com: watching can't count for anyone.
            Err(AppError::WebSessionRequired) => return,
            Err(e) => log::warn!("watch: {slug}: {e}"),
        }
        tokio::select! {
            _ = &mut stop => return,
            _ = tokio::time::sleep(RETRY_AFTER) => {}
        }
    }
}

/// Makes `wanted` exactly the set of channels being tracked: stops the others and starts the new ones.
fn reconcile(app: &tauri::AppHandle, watch: &WatchState, wanted: Vec<String>) -> AppResult<()> {
    if wanted.len() > MAX_TRACKED || wanted.iter().any(|slug| !is_slug(slug)) {
        return Err(AppError::invalid_request("not a list of channel slugs"));
    }
    let mut current = watch.current.lock().expect("watch state");
    let gone: Vec<String> = current.keys().filter(|slug| !wanted.contains(slug)).cloned().collect();
    for slug in gone {
        if let Some(stop) = current.remove(&slug) {
            let _ = stop.send(());
        }
    }
    for slug in wanted {
        if current.contains_key(&slug) {
            continue;
        }
        let (stop_tx, stop_rx) = oneshot::channel();
        current.insert(slug.clone(), stop_tx);
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            use tauri::Manager;
            let state = app.state::<AppState>();
            let watch = app.state::<WatchState>();
            track(&state, &watch, slug.clone(), stop_rx).await;
            // Ended by itself (offline, signed out): forget it, so asking again starts over.
            let mut current = watch.current.lock().expect("watch state");
            if current.get(&slug).is_some_and(|stop| stop.is_closed()) {
                current.remove(&slug);
            }
        });
    }
    Ok(())
}

/// The channel whose live stream is playing in the app, or `None` when nothing
/// live is playing (paused, offline, left the channel).
#[tauri::command]
pub fn watch_tracking(app: tauri::AppHandle, watch: State<'_, WatchState>, slug: Option<String>) -> AppResult<()> {
    reconcile(&app, &watch, slug.into_iter().collect())
}

/// The channels whose live streams are playing at once (the multistream): each counts as watched.
#[tauri::command]
pub fn watch_tracking_set(app: tauri::AppHandle, watch: State<'_, WatchState>, slugs: Vec<String>) -> AppResult<()> {
    reconcile(&app, &watch, slugs)
}

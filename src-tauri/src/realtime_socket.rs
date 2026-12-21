//! WebSockets to Kick's Centrifugo realtime servers, opened here instead of in the page.
//!
//! The servers answer the upgrade with 403 unless its Origin is kick.com's or missing (checked 2026-11-12:
//! `http://tauri.localhost` and `http://localhost:1420` refused, `https://kick.com` and none accepted). A socket in the
//! WebView always carries the app's own origin and the page can't change it, so the page asks for the socket here,
//! where the Origin is set as kick.com's (as `watch.rs` already does for Kick's viewer socket). Only the realtime
//! servers can be reached this way; the page sends and receives text frames through `realtime_send` and the channel.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;

use futures_util::{SinkExt, StreamExt};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, Webview};
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::tungstenite::Message;

use crate::error::{AppError, AppResult};

/// The chat socket and the signed-in user's socket per window, with room to spare for popouts and reconnects.
const MAX_OPEN: usize = 16;
/// The protocol's commands are small JSON; anything bigger is not something the page should be sending.
const MAX_FRAME: usize = 64 * 1024;
const HOST_SUFFIX: &str = ".platform.kick.com";
const PATH: &str = "/connection/websocket";

/// What the page hears about its socket.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SocketEvent {
    Open,
    Message { data: String },
    Close { code: u16, reason: String },
}

enum Outgoing {
    Text(String),
    Close,
}

#[derive(Default)]
pub struct RealtimeSockets {
    next_id: AtomicU32,
    /// Each open socket by id, with the label of the webview that opened it.
    open: Mutex<HashMap<u32, (String, mpsc::UnboundedSender<Outgoing>)>>,
}

/// Closes the sockets a webview opened. Called when it starts loading a page: a reload leaves the old page's sockets
/// running with nobody listening (Tauri warns "Couldn't find callback id" for each frame) until they pile up to the limit.
pub fn close_for_webview(sockets: &RealtimeSockets, label: &str) {
    for (owner, tx) in sockets.open.lock().expect("realtime sockets").values() {
        if owner == label {
            let _ = tx.send(Outgoing::Close);
        }
    }
}

/// `wss://<anything>.platform.kick.com/connection/websocket` and nothing else: no port, user, query or fragment.
pub fn realtime_url_ok(raw: &str) -> bool {
    let Ok(url) = reqwest::Url::parse(raw) else { return false };
    url.scheme() == "wss"
        && url.host_str().is_some_and(|h| h.ends_with(HOST_SUFFIX) && h.len() > HOST_SUFFIX.len())
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && url.path() == PATH
        && url.query().is_none()
        && url.fragment().is_none()
}

/// Opens a socket to one of Kick's realtime servers; returns its id at once and reports `open`, each text frame, and
/// the close (always exactly one, also when connecting fails) on `on_event`.
#[tauri::command]
pub async fn realtime_open(
    url: String,
    on_event: Channel<SocketEvent>,
    app: AppHandle,
    webview: Webview,
    sockets: State<'_, RealtimeSockets>,
) -> AppResult<u32> {
    if !realtime_url_ok(&url) {
        return Err(AppError::invalid_request("not a Kick realtime server"));
    }
    let mut request = url.into_client_request().map_err(|e| AppError::invalid_request(e.to_string()))?;
    let headers = request.headers_mut();
    headers.insert("Origin", "https://kick.com".parse().expect("static header"));
    headers.insert("User-Agent", crate::kick::USER_AGENT.parse().expect("static header"));
    let (tx, mut outgoing) = mpsc::unbounded_channel();
    let id = {
        let mut open = sockets.open.lock().expect("realtime sockets");
        // Sockets whose task ended are dropped from the map by the task itself; a full map means a leak in the page.
        if open.len() >= MAX_OPEN {
            return Err(AppError::invalid_request("too many realtime sockets"));
        }
        let id = sockets.next_id.fetch_add(1, Ordering::Relaxed);
        open.insert(id, (webview.label().to_string(), tx));
        id
    };

    tauri::async_runtime::spawn(async move {
        let (code, reason) = run(request, &on_event, &mut outgoing).await;
        app.state::<RealtimeSockets>().open.lock().expect("realtime sockets").remove(&id);
        let _ = on_event.send(SocketEvent::Close { code, reason });
    });
    Ok(id)
}

async fn run(
    request: tokio_tungstenite::tungstenite::handshake::client::Request,
    on_event: &Channel<SocketEvent>,
    outgoing: &mut mpsc::UnboundedReceiver<Outgoing>,
) -> (u16, String) {
    let socket = match tokio_tungstenite::connect_async(request).await {
        Ok((socket, _)) => socket,
        Err(e) => {
            log::warn!("realtime socket: connect failed: {e}");
            // 1006, as a browser reports a socket that never opened.
            return (1006, String::new());
        }
    };
    if on_event.send(SocketEvent::Open).is_err() {
        return (1001, "page gone".into());
    }
    let (mut tx, mut rx) = socket.split();
    loop {
        tokio::select! {
            out = outgoing.recv() => match out {
                Some(Outgoing::Text(text)) => {
                    if tx.send(Message::Text(text.into())).await.is_err() {
                        return (1006, String::new());
                    }
                }
                // Closed by the page, or every sender dropped.
                Some(Outgoing::Close) | None => {
                    let _ = tx.close().await;
                    return (1000, String::new());
                }
            },
            incoming = rx.next() => match incoming {
                Some(Ok(Message::Text(text))) => {
                    // The page is gone (window closed): nothing left to read for.
                    if on_event.send(SocketEvent::Message { data: text.to_string() }).is_err() {
                        let _ = tx.close().await;
                        return (1001, "page gone".into());
                    }
                }
                Some(Ok(Message::Close(frame))) => {
                    return frame.map(|f| (u16::from(f.code), f.reason.to_string())).unwrap_or((1005, String::new()));
                }
                // tungstenite answers pings itself; binary frames aren't part of the JSON protocol.
                Some(Ok(_)) => {}
                Some(Err(e)) => {
                    log::warn!("realtime socket: {e}");
                    return (1006, String::new());
                }
                None => return (1006, String::new()),
            },
        }
    }
}

#[tauri::command]
pub fn realtime_send(id: u32, text: String, sockets: State<'_, RealtimeSockets>) -> AppResult<()> {
    if text.len() > MAX_FRAME {
        return Err(AppError::invalid_request("realtime frame too large"));
    }
    let open = sockets.open.lock().expect("realtime sockets");
    let (_, tx) = open.get(&id).ok_or_else(|| AppError::invalid_request("no such realtime socket"))?;
    tx.send(Outgoing::Text(text)).map_err(|_| AppError::invalid_request("realtime socket closed"))
}

#[tauri::command]
pub fn realtime_close(id: u32, sockets: State<'_, RealtimeSockets>) {
    if let Some((_, tx)) = sockets.open.lock().expect("realtime sockets").get(&id) {
        let _ = tx.send(Outgoing::Close);
    }
}

#[cfg(test)]
mod tests {
    use super::{close_for_webview, realtime_url_ok, Outgoing, RealtimeSockets};
    use tokio::sync::mpsc;

    #[test]
    fn a_reloaded_page_closes_only_its_own_sockets() {
        let sockets = RealtimeSockets::default();
        let (main_tx, mut main_rx) = mpsc::unbounded_channel();
        let (popout_tx, mut popout_rx) = mpsc::unbounded_channel();
        sockets.open.lock().unwrap().insert(1, ("main".into(), main_tx));
        sockets.open.lock().unwrap().insert(2, ("popout".into(), popout_tx));
        close_for_webview(&sockets, "main");
        assert!(matches!(main_rx.try_recv(), Ok(Outgoing::Close)));
        assert!(popout_rx.try_recv().is_err());
    }

    #[test]
    fn only_kicks_realtime_servers_can_be_reached() {
        for ok in [
            "wss://realtime.us-west-2.platform.kick.com/connection/websocket",
            "wss://realtime.sa-east-1.platform.kick.com/connection/websocket",
        ] {
            assert!(realtime_url_ok(ok), "{ok}");
        }
        for bad in [
            "ws://realtime.us-west-2.platform.kick.com/connection/websocket",
            "wss://evil.com/connection/websocket",
            "wss://platform.kick.com.evil.com/connection/websocket",
            "wss://.platform.kick.com/connection/websocket",
            "wss://realtime.us-west-2.platform.kick.com:8443/connection/websocket",
            "wss://user@realtime.us-west-2.platform.kick.com/connection/websocket",
            "wss://realtime.us-west-2.platform.kick.com/other",
            "wss://realtime.us-west-2.platform.kick.com/connection/websocket?x=1",
            "wss://realtime.us-west-2.platform.kick.com/connection/websocket#x",
            "https://realtime.us-west-2.platform.kick.com/connection/websocket",
            "not a url",
        ] {
            assert!(!realtime_url_ok(bad), "{bad}");
        }
    }
}

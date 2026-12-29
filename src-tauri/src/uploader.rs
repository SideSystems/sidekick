//! Configurable media uploader for chat paste & drag-and-drop:
//! - `kappalol`: https://kappalol.com/api/upload (multipart `file`, supports images, animated GIF/WebP and videos).
//! - `custom`: ShareX/Chatterino-style multipart HTTPS endpoint with custom form field, optional header and JSON path.

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{LazyLock, Mutex, PoisonError};
use std::time::Duration;

use percent_encoding::percent_decode_str;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::oneshot;

use crate::error::{AppError, AppResult};
use crate::AppState;

const KAPPALOL_UPLOAD_URL: &str = "https://kappalol.com/api/upload";
const KAPPALOL_OBJECT_URL: &str = "https://kappalol.com/api/object";
const KAPPALOL_BASE: &str = "https://kappalol.com/";

/// 50 MiB cap for photos and videos uploaded via kappalol or a custom uploader.
const MAX_MEDIA_BYTES: usize = 50 * 1024 * 1024;
/// Enough for the largest file on a slow line (50 MB at 1 Mb/s).
const MEDIA_UPLOAD_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const UPLOAD_CHUNK_BYTES: usize = 64 * 1024;
const MAX_REDIRECTS: usize = 5;
const RESOLVE_TIMEOUT: Duration = Duration::from_secs(8);

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadMeta {
    /// Names the upload in its "upload-progress" events; empty: nobody follows it.
    #[serde(default)]
    id: String,
    preset: String,
    filename: String,
    mime: String,
    #[serde(default)]
    custom_url: String,
    #[serde(default)]
    custom_form_field: String,
    #[serde(default)]
    custom_auth_header: String,
    #[serde(default)]
    custom_json_path: String,
}

#[derive(Clone, Serialize)]
struct Progress {
    id: String,
    percent: usize,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UploadResult {
    pub link: String,
    pub delete_url: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KappalolMedia {
    pub url: String,
    pub kind: String,
}

fn is_kappalol_id(id: &str) -> bool {
    (2..=32).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
}

/// Rejects localhost, `.local`, `.internal`, and private/link-local IPs so a misconfigured custom uploader cannot hit LAN services.
fn is_public_https_url(url: &reqwest::Url) -> bool {
    if url.scheme() != "https" || !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    let Some(host) = url.host_str() else { return false };
    let lower = host.to_ascii_lowercase();
    if lower == "localhost" || lower.ends_with(".localhost") || lower.ends_with(".local") || lower.ends_with(".internal") {
        return false;
    }
    if let Ok(ip) = host.trim_matches(|c| c == '[' || c == ']').parse::<IpAddr>() {
        return match ip {
            IpAddr::V4(v4) => {
                !(v4.is_loopback()
                    || v4.is_private()
                    || v4.is_link_local()
                    || v4.is_unspecified()
                    || v4.is_broadcast()
                    || v4.is_multicast())
            }
            IpAddr::V6(v6) => !(v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80),
        };
    }
    lower.contains('.')
}

/// Sanitizes a filename for the `Content-Disposition` multipart header.
fn safe_filename(name: &str, mime: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .take(80)
        .collect();
    if !cleaned.is_empty() && !cleaned.starts_with('.') {
        return cleaned;
    }
    let ext = match mime.to_ascii_lowercase().as_str() {
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        "video/mp4" => "mp4",
        "video/webm" => "webm",
        "video/quicktime" => "mov",
        _ => "png",
    };
    format!("upload.{ext}")
}

fn safe_field_name(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
        .take(40)
        .collect();
    if cleaned.is_empty() { "file".into() } else { cleaned }
}

fn safe_mime(mime: &str) -> String {
    let cleaned = mime.trim().to_ascii_lowercase();
    let ok = (cleaned.starts_with("image/") || cleaned.starts_with("video/"))
        && cleaned.len() <= 64
        && cleaned.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '-' | '+' | '.'));
    if ok { cleaned } else { "application/octet-stream".into() }
}

/// Builds a minimal RFC 7578 `multipart/form-data` body without pulling an extra reqwest feature.
fn build_multipart_body(boundary: &str, field: &str, filename: &str, mime: &str, bytes: &[u8]) -> Vec<u8> {
    let mut body = Vec::with_capacity(bytes.len() + 256);
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(format!("Content-Disposition: form-data; name=\"{field}\"; filename=\"{filename}\"\r\n").as_bytes());
    body.extend_from_slice(format!("Content-Type: {mime}\r\n\r\n").as_bytes());
    body.extend_from_slice(bytes);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

/// Parses an optional single header line like `Authorization: Bearer xyz` or `X-API-Key: abc`.
fn parse_auth_header(raw: &str) -> AppResult<Option<(String, String)>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let Some((name, value)) = trimmed.split_once(':') else {
        return Err(AppError::invalid_request("custom header must be in 'Header-Name: value' format"));
    };
    let name = name.trim();
    let value = value.trim();
    if name.is_empty()
        || value.is_empty()
        || !name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        || value.chars().any(|c| c.is_control())
    {
        return Err(AppError::invalid_request("custom header contains invalid characters"));
    }
    Ok(Some((name.to_owned(), value.to_owned())))
}

/// Extracts a string from JSON by dot-separated path (e.g. `link`, `data.url`), or reads a direct `https://` string.
fn extract_link(body_text: &str, json_path: &str) -> AppResult<String> {
    let path = json_path.trim();
    let candidate = if path.is_empty() {
        body_text.trim().to_owned()
    } else {
        let value: serde_json::Value = serde_json::from_str(body_text)
            .map_err(|_| AppError::InvalidResponse { message: "uploader did not return JSON".into() })?;
        let mut cursor = &value;
        for segment in path.split('.').filter(|s| !s.is_empty()) {
            cursor = cursor
                .get(segment)
                .ok_or_else(|| AppError::InvalidResponse { message: format!("uploader response missing '{path}'") })?;
        }
        cursor
            .as_str()
            .ok_or_else(|| AppError::InvalidResponse { message: format!("uploader field '{path}' is not a link") })?
            .trim()
            .to_owned()
    };
    let parsed = reqwest::Url::parse(&candidate)
        .map_err(|_| AppError::InvalidResponse { message: "uploader returned an invalid link".into() })?;
    if !is_public_https_url(&parsed) {
        return Err(AppError::InvalidResponse { message: "uploader link must be a public https:// URL".into() });
    }
    Ok(parsed.into())
}

/// The body in pieces, telling how many percent of it have been taken for sending whenever that changes.
fn body_with_progress(bytes: bytes::Bytes, on_progress: impl Fn(usize) + Send + 'static) -> reqwest::Body {
    let total = bytes.len();
    let mut last = 0;
    let pieces = (0..total).step_by(UPLOAD_CHUNK_BYTES).map(move |start| {
        let end = (start + UPLOAD_CHUNK_BYTES).min(total);
        let percent = end * 100 / total;
        if percent != last {
            last = percent;
            on_progress(percent);
        }
        Ok::<_, std::convert::Infallible>(bytes.slice(start..end))
    });
    reqwest::Body::wrap_stream(futures_util::stream::iter(pieces))
}

/// Where a 307 or 308 answer wants the same upload sent again.
fn resend_to(response: &reqwest::Response) -> Option<reqwest::Url> {
    if !matches!(response.status().as_u16(), 307 | 308) {
        return None;
    }
    let location = response.headers().get(reqwest::header::LOCATION)?.to_str().ok()?;
    response.url().join(location).ok()
}

/// How many seconds a refused upload should wait: `Retry-After`, or kappalol's `x-rate-limit-reset` (a Unix time).
fn limit_wait(headers: &reqwest::header::HeaderMap, now: u64) -> Option<u64> {
    let number = |name: &str| headers.get(name)?.to_str().ok()?.trim().parse::<u64>().ok();
    number("retry-after").or_else(|| number("x-rate-limit-reset")?.checked_sub(now))
}

async fn upload_multipart(
    http: &reqwest::Client,
    endpoint: &str,
    field: &str,
    auth_header: Option<(String, String)>,
    json_path: &str,
    filename: &str,
    mime: &str,
    bytes: &[u8],
    read_delete_key: bool,
    on_progress: impl Fn(usize) + Clone + Send + 'static,
) -> AppResult<UploadResult> {
    let boundary = format!("----SideKickUpload{:016x}", rand::random::<u64>());
    let body = bytes::Bytes::from(build_multipart_body(&boundary, field, filename, mime, bytes));
    let mut url = reqwest::Url::parse(endpoint).map_err(|_| AppError::invalid_request("uploader URL is invalid"))?;
    let mut auth_header = auth_header;
    let mut redirects = 0;
    // One limit for all, so that redirects do not start it over.
    let deadline = std::time::Instant::now() + MEDIA_UPLOAD_TIMEOUT;
    let response = loop {
        let mut req = http
            .post(url.clone())
            .header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
            .header("Accept", "application/json, text/plain;q=0.9")
            // A streamed body has no length of its own.
            .header("Content-Length", body.len())
            .body(body_with_progress(body.clone(), on_progress.clone()))
            .timeout(deadline.saturating_duration_since(std::time::Instant::now()));
        if let Some((name, value)) = &auth_header {
            req = req.header(name, value);
        }
        let response = req.send().await?;
        // reqwest cannot send a streamed body again, so it leaves these two redirects to us.
        let Some(next) = resend_to(&response).filter(|_| redirects < MAX_REDIRECTS) else { break response };
        if next.origin() != url.origin() {
            if !is_public_https_url(&next) {
                return Err(AppError::invalid_request("uploader redirects to an address that is not public https://"));
            }
            // The key is for the server the user set up.
            auth_header = None;
        }
        url = next;
        redirects += 1;
    };
    let status = response.status();
    if status == reqwest::StatusCode::TOO_MANY_REQUESTS {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs());
        return Err(AppError::RateLimited { retry_after_secs: limit_wait(response.headers(), now) });
    }
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let text = response.text().await?;
    let link = extract_link(&text, json_path)?;
    let delete_url = if read_delete_key {
        serde_json::from_str::<serde_json::Value>(&text)
            .ok()
            .and_then(|v| v["delete"].as_str().map(str::to_owned))
            .filter(|u| reqwest::Url::parse(u).is_ok_and(|parsed| is_public_https_url(&parsed)))
    } else {
        None
    };
    Ok(UploadResult { link, delete_url })
}

/// Running uploads by id, with what stops them. `None`: stopped before its bytes got here from the page.
static STOPS: LazyLock<Mutex<HashMap<String, Option<oneshot::Sender<()>>>>> = LazyLock::new(Mutex::default);

/// Runs an upload until it ends or `cancel_upload` is called with its id; stopping drops it, which closes its connection.
async fn cancellable<T>(id: &str, upload: impl std::future::Future<Output = AppResult<T>>) -> AppResult<T> {
    if id.is_empty() {
        return upload.await;
    }
    let cancelled = || Err(AppError::invalid_request("upload cancelled"));
    let (stop, stopped) = oneshot::channel();
    {
        let mut stops = STOPS.lock().unwrap_or_else(PoisonError::into_inner);
        if stops.remove(id).is_some() {
            return cancelled();
        }
        stops.insert(id.to_owned(), Some(stop));
    }
    let result = tokio::select! {
        result = upload => result,
        _ = stopped => cancelled(),
    };
    STOPS.lock().unwrap_or_else(PoisonError::into_inner).remove(id);
    result
}

/// Stops the upload with this id, also one whose file is still on its way from the page.
#[tauri::command]
pub fn cancel_upload(id: String) {
    let mut stops = STOPS.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some(Some(stop)) = stops.remove(&id) {
        let _ = stop.send(());
    } else {
        stops.insert(id, None);
    }
}

/// Uploads raw image or video bytes using the configured uploader (`kappalol` or `custom`).
/// Expects raw binary payload in `request.body()` and URL-encoded JSON metadata in header `x-upload-meta`.
#[tauri::command]
pub async fn upload_media(app: AppHandle, state: State<'_, AppState>, request: tauri::ipc::Request<'_>) -> AppResult<UploadResult> {
    let meta_header = request
        .headers()
        .get("x-upload-meta")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| AppError::invalid_request("missing upload metadata"))?;
    let decoded_meta = percent_decode_str(meta_header).decode_utf8_lossy();
    let meta: UploadMeta = serde_json::from_str(&decoded_meta)
        .map_err(|_| AppError::invalid_request("invalid upload metadata"))?;

    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(raw) => raw.clone(),
        _ => return Err(AppError::invalid_request("upload payload must be binary")),
    };
    if bytes.is_empty() || bytes.len() > MAX_MEDIA_BYTES {
        return Err(AppError::invalid_request("file is empty or exceeds the 50 MB limit"));
    }

    let mime = safe_mime(&meta.mime);
    let filename = safe_filename(&meta.filename, &mime);
    let id = meta.id.clone();
    let upload_id = meta.id.clone();
    let on_progress = move |percent| {
        if !id.is_empty() {
            let _ = app.emit("upload-progress", Progress { id: id.clone(), percent });
        }
    };

    let upload = async {
        match meta.preset.as_str() {
            "kappalol" => {
                upload_multipart(&state.http, KAPPALOL_UPLOAD_URL, "file", None, "link", &filename, &mime, &bytes, true, on_progress).await
            }
            "custom" => {
                let parsed = reqwest::Url::parse(meta.custom_url.trim())
                    .map_err(|_| AppError::invalid_request("custom uploader URL is invalid"))?;
                if !is_public_https_url(&parsed) {
                    return Err(AppError::invalid_request("custom uploader URL must be a public https:// address"));
                }
                let auth_header = parse_auth_header(&meta.custom_auth_header)?;
                let field = safe_field_name(&meta.custom_form_field);
                upload_multipart(
                    &state.http,
                    parsed.as_str(),
                    &field,
                    auth_header,
                    &meta.custom_json_path,
                    &filename,
                    &mime,
                    &bytes,
                    false,
                    on_progress,
                )
                .await
            }
            _ => Err(AppError::invalid_request("unknown uploader preset")),
        }
    };
    cancellable(&upload_id, upload).await
}

/// Whether a kappalol object is an image or a video. Some mp4 uploads carry the type `image/mp4`.
fn media_kind(mime: &str) -> Option<&'static str> {
    if mime.starts_with("video/") || mime == "image/mp4" {
        Some("video")
    } else if mime.starts_with("image/") {
        Some("image")
    } else {
        None
    }
}

/// Resolves a `https://kappalol.com/<id>` share link via `GET /api/object?id=<id>` so chat knows whether it is an image or video.
#[tauri::command]
pub async fn resolve_kappalol(state: State<'_, AppState>, id: String) -> AppResult<Option<KappalolMedia>> {
    if !is_kappalol_id(&id) {
        return Err(AppError::invalid_request("not a kappalol id"));
    }
    let response = state
        .http
        .get(KAPPALOL_OBJECT_URL)
        .query(&[("id", id.as_str())])
        .timeout(RESOLVE_TIMEOUT)
        .send()
        .await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let body: serde_json::Value = response.json().await?;
    let mime = body["type"].as_str().unwrap_or("").to_ascii_lowercase();
    let Some(kind) = media_kind(&mime) else {
        return Ok(None);
    };
    Ok(Some(KappalolMedia { url: format!("{KAPPALOL_BASE}{id}"), kind: kind.into() }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_https_url_blocks_private_and_http_targets() {
        let ok = |u: &str| is_public_https_url(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://kappalol.com/api/upload"));
        assert!(ok("https://i.nuuls.com/upload"));
        assert!(!ok("http://kappalol.com/api/upload"));
        assert!(!ok("https://localhost/upload"));
        assert!(!ok("https://127.0.0.1/upload"));
        assert!(!ok("https://192.168.1.5/upload"));
        assert!(!ok("https://10.0.0.1/upload"));
        assert!(!ok("https://myhost.local/upload"));
        assert!(!ok("https://user:pass@kappalol.com/upload"));
    }

    #[test]
    fn extract_link_supports_json_paths_and_plain_text() {
        let json = r#"{"id":"abc","link":"https://kappalol.com/abc","nested":{"url":"https://cdn.example.com/1.mp4"}}"#;
        assert_eq!(extract_link(json, "link").unwrap(), "https://kappalol.com/abc");
        assert_eq!(extract_link(json, "nested.url").unwrap(), "https://cdn.example.com/1.mp4");
        assert_eq!(extract_link("  https://cdn.example.com/pic.png \n", "").unwrap(), "https://cdn.example.com/pic.png");
        assert!(extract_link(json, "missing").is_err());
        assert!(extract_link("http://insecure.example.com/a.png", "").is_err());
    }

    #[test]
    fn multipart_body_formats_headers_and_bytes() {
        let body = build_multipart_body("BOUND", "file", "clip.mp4", "video/mp4", b"DATA");
        let text = String::from_utf8(body).unwrap();
        assert!(text.starts_with("--BOUND\r\nContent-Disposition: form-data; name=\"file\"; filename=\"clip.mp4\"\r\nContent-Type: video/mp4\r\n\r\nDATA\r\n--BOUND--\r\n"));
    }

    #[test]
    fn parse_auth_header_validates_format() {
        assert_eq!(parse_auth_header("").unwrap(), None);
        assert_eq!(
            parse_auth_header("Authorization: Bearer abc123").unwrap(),
            Some(("Authorization".into(), "Bearer abc123".into()))
        );
        assert!(parse_auth_header("no-colon").is_err());
        assert!(parse_auth_header("Bad Header: x").is_err());
    }

    #[test]
    fn tells_kappalol_images_from_videos() {
        assert_eq!(media_kind("image/png"), Some("image"));
        assert_eq!(media_kind("video/webm"), Some("video"));
        assert_eq!(media_kind("image/mp4"), Some("video"));
        assert_eq!(media_kind("text/plain"), None);
    }

    /// Uploads a file to a local server that gives these answers, one per request, and checks that each request brings the whole file.
    async fn upload_answered_with(answers: Vec<String>) -> (AppResult<UploadResult>, Vec<usize>) {
        use std::sync::Arc;
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/upload", listener.local_addr().unwrap());
        let file: Vec<u8> = (0..300_000u32).map(|n| n as u8).collect();
        let sent = file.clone();
        let server = tokio::spawn(async move {
            for answer in answers {
                let (mut socket, _) = listener.accept().await.unwrap();
                let (mut got, mut buffer) = (Vec::new(), [0; 16 * 1024]);
                loop {
                    let n = socket.read(&mut buffer).await.unwrap();
                    assert!(n > 0, "the request ended early");
                    got.extend_from_slice(&buffer[..n]);
                    let Some(head) = got.windows(4).position(|w| w == b"\r\n\r\n") else { continue };
                    let headers = String::from_utf8_lossy(&got[..head]).to_ascii_lowercase();
                    assert!(!headers.contains("transfer-encoding"));
                    assert!(headers.contains("x-key: secret"));
                    let length: usize = headers.split("content-length: ").nth(1).unwrap().lines().next().unwrap().parse().unwrap();
                    if got.len() - head - 4 == length {
                        assert!(got.windows(sent.len()).any(|w| w == sent));
                        break;
                    }
                }
                socket.write_all(answer.as_bytes()).await.unwrap();
            }
        });
        let seen = Arc::new(Mutex::new(Vec::new()));
        let log = seen.clone();
        let key = Some(("X-Key".to_owned(), "secret".to_owned()));
        let http = reqwest::Client::new();
        let result = upload_multipart(&http, &endpoint, "file", key, "link", "a.mp4", "video/mp4", &file, true, move |p| {
            log.lock().unwrap().push(p)
        })
        .await;
        server.await.unwrap();
        let seen = seen.lock().unwrap().clone();
        (result, seen)
    }

    fn link_answer() -> String {
        let body = r#"{"link":"https://kappalol.com/abc"}"#;
        format!("HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: {}\r\n\r\n{body}", body.len())
    }

    fn redirect_answer(status: u16, to: &str) -> String {
        format!("HTTP/1.1 {status} Redirect\r\nlocation: {to}\r\nconnection: close\r\ncontent-length: 0\r\n\r\n")
    }

    #[tokio::test]
    async fn sends_the_whole_file_with_its_length_and_tells_the_progress() {
        let (result, seen) = upload_answered_with(vec![link_answer()]).await;
        assert_eq!(result.unwrap().link, "https://kappalol.com/abc");
        assert!(seen.len() > 2 && seen.is_sorted() && seen.last() == Some(&100), "{seen:?}");
    }

    #[tokio::test]
    async fn sends_the_file_again_where_a_redirect_points() {
        for status in [307, 308] {
            let (result, _) = upload_answered_with(vec![redirect_answer(status, "/moved"), link_answer()]).await;
            assert_eq!(result.unwrap().link, "https://kappalol.com/abc");
        }
        let (result, _) = upload_answered_with(vec![redirect_answer(307, "https://192.168.0.1/upload")]).await;
        assert!(result.is_err());
    }

    #[tokio::test]
    async fn stops_an_upload_that_runs_or_is_about_to() {
        let running = tokio::spawn(cancellable("running", std::future::pending::<AppResult<()>>()));
        while !STOPS.lock().unwrap().contains_key("running") {
            tokio::task::yield_now().await;
        }
        cancel_upload("running".into());
        assert!(running.await.unwrap().is_err());

        cancel_upload("early".into());
        assert!(cancellable("early", async { Ok(()) }).await.is_err());

        assert!(cancellable("other", async { Ok(()) }).await.is_ok());
        let stops = STOPS.lock().unwrap();
        assert!(["running", "early", "other"].iter().all(|id| !stops.contains_key(*id)));
    }

    #[test]
    fn reads_how_long_a_limit_lasts() {
        let wait = |name: &'static str, value: &str| {
            let mut headers = reqwest::header::HeaderMap::new();
            headers.insert(name, value.parse().unwrap());
            limit_wait(&headers, 1_000)
        };
        assert_eq!(wait("retry-after", "30"), Some(30));
        assert_eq!(wait("x-rate-limit-reset", "1045"), Some(45));
        assert_eq!(wait("x-rate-limit-reset", "900"), None);
        assert_eq!(wait("retry-after", "soon"), None);
    }

    #[test]
    fn validates_kappalol_ids() {
        assert!(is_kappalol_id("aB39_x-1"));
        assert!(!is_kappalol_id("a"));
        assert!(!is_kappalol_id("../secret"));
    }
}

//! Resolves image share pages to their image, for chat embeds. ctrlv.cz links
//! (https://ctrlv.cz/PL22) point at an HTML page; the screenshot itself is the
//! page's `<img id="preview" src="/shots/…">`. The page has no CORS, so the
//! native layer fetches it. Only ctrlv codes are accepted, and only a
//! /shots/… image path on the same host comes back.

use std::time::Duration;

use base64::Engine;
use tauri::State;

use crate::error::{AppError, AppResult};
use crate::AppState;

const CTRLV_BASE: &str = "https://ctrlv.cz/";
const MAX_PAGE_BYTES: usize = 512 * 1024;
const TIMEOUT: Duration = Duration::from_secs(8);
/// ctrlv.cz can hold requests for many seconds and then answer them together, but some it never answers: wait long, then ask again.
const CTRLV_TRIES: usize = 3;
const CTRLV_ANSWER_TIMEOUT: Duration = Duration::from_secs(20);
/// For all tries of one link; when the picture is copied, for the page and the picture together. (In the chat the webview loads the picture.)
const CTRLV_TIMEOUT: Duration = Duration::from_secs(45);
const MAX_CTRLV_BYTES: usize = 20 * 1024 * 1024;

fn is_ctrlv_code(code: &str) -> bool {
    (2..=16).contains(&code.len()) && code.chars().all(|c| c.is_ascii_alphanumeric())
}

/// The `src` of the `<img … id="preview" …>` tag, when it's a /shots/ image path.
fn preview_src(html: &str) -> Option<String> {
    let mut rest = html;
    while let Some(start) = rest.find("<img") {
        let tag_end = rest[start..].find('>')? + start;
        let tag = &rest[start..tag_end];
        rest = &rest[tag_end..];
        if !tag.contains("id=\"preview\"") {
            continue;
        }
        let src_start = tag.find("src=\"")? + "src=\"".len();
        let src_len = tag[src_start..].find('"')?;
        let src = &tag[src_start..src_start + src_len];
        return is_shot_path(src).then(|| src.to_string());
    }
    None
}

fn is_shot_path(path: &str) -> bool {
    path.starts_with("/shots/") && !path.contains("..") && path.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '-' | '_'))
}

async fn get_ctrlv(http: &reqwest::Client, url: &str) -> AppResult<reqwest::Response> {
    let mut last = AppError::Network { message: "ctrlv.cz did not answer".into() };
    for _ in 0..CTRLV_TRIES {
        match tokio::time::timeout(CTRLV_ANSWER_TIMEOUT, http.get(url).timeout(CTRLV_TIMEOUT).send()).await {
            Ok(Ok(response)) if response.status().is_server_error() => {
                last = AppError::Http { status: response.status().as_u16(), detail: None };
            }
            Ok(Ok(response)) => return Ok(response),
            Ok(Err(error)) => last = error.into(),
            Err(_) => {}
        }
    }
    Err(last)
}

async fn within_ctrlv_timeout<T>(work: impl std::future::Future<Output = AppResult<T>>) -> AppResult<T> {
    tokio::time::timeout(CTRLV_TIMEOUT, work)
        .await
        .unwrap_or_else(|_| Err(AppError::Network { message: "ctrlv.cz did not answer in time".into() }))
}

/// The `/shots/…` path of the picture on a ctrlv share page, or `None` when the page has no image.
async fn ctrlv_shot(http: &reqwest::Client, code: &str) -> AppResult<Option<String>> {
    let response = get_ctrlv(http, &format!("{CTRLV_BASE}{code}")).await?;
    let status = response.status();
    // Refused for now, which says nothing about the picture: "no image" would be remembered.
    if matches!(status.as_u16(), 403 | 429) {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    if !status.is_success() {
        return Ok(None);
    }
    let bytes = response.bytes().await?;
    if bytes.len() > MAX_PAGE_BYTES {
        return Ok(None);
    }
    Ok(preview_src(&String::from_utf8_lossy(&bytes)))
}

/// `https://ctrlv.cz/shots/…` for a ctrlv share code, or `None` when the page has no image.
#[tauri::command]
pub async fn resolve_ctrlv(state: State<'_, AppState>, code: String) -> AppResult<Option<String>> {
    if !is_ctrlv_code(&code) {
        return Err(AppError::invalid_request("not a ctrlv code"));
    }
    Ok(within_ctrlv_timeout(ctrlv_shot(&state.http, &code)).await?.map(|path| format!("https://ctrlv.cz{path}")))
}

/// The bytes of a ctrlv picture, for moving it to another host. `path` is that of its link: a share code (`/PL22`) or the picture (`/shots/…`).
#[tauri::command]
pub async fn fetch_ctrlv_image(state: State<'_, AppState>, path: String) -> AppResult<tauri::ipc::Response> {
    within_ctrlv_timeout(async {
        let code = path.trim_matches('/');
        let shot = if is_shot_path(&path) {
            path
        } else if is_ctrlv_code(code) {
            ctrlv_shot(&state.http, code).await?.ok_or_else(|| AppError::InvalidResponse { message: "ctrlv has no such picture".into() })?
        } else {
            return Err(AppError::invalid_request("not a ctrlv picture"));
        };
        let response = get_ctrlv(&state.http, &format!("https://ctrlv.cz{shot}")).await?;
        image_bytes(response, MAX_CTRLV_BYTES).await
    })
    .await
}

/// The body of an answer that must be a picture of at most `max` bytes.
async fn image_bytes(response: reqwest::Response, max: usize) -> AppResult<tauri::ipc::Response> {
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let is_image = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("image/"));
    if !is_image {
        return Err(AppError::InvalidResponse { message: "not an image".into() });
    }
    let bytes = response.bytes().await?;
    if bytes.len() > max {
        return Err(AppError::InvalidResponse { message: "image is too large".into() });
    }
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

/// Tenor slugs look like `hello-hi-wave-gif-27184381`: dash-separated word characters ending in the numeric id.
fn is_tenor_slug(slug: &str) -> bool {
    let id = slug.rsplit('-').next().unwrap_or("");
    slug.len() <= 200
        && slug.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        && (5..=25).contains(&id.len())
        && id.chars().all(|c| c.is_ascii_digit())
}

/// The `og:image` URL of a page.
fn og_image(html: &str) -> Option<reqwest::Url> {
    let mut rest = html;
    while let Some(start) = rest.find("<meta") {
        let tag_end = rest[start..].find('>')? + start;
        let tag = &rest[start..tag_end];
        rest = &rest[tag_end..];
        if !tag.contains("property=\"og:image\"") {
            continue;
        }
        let src_start = tag.find("content=\"")? + "content=\"".len();
        let src = &tag[src_start..src_start + tag[src_start..].find('"')?];
        return reqwest::Url::parse(src).ok();
    }
    None
}

/// Whether `host` is `<prefix><digits>.<domain>`, e.g. `media1.tenor.com`.
fn numbered_host(host: &str, prefix: &str, domain: &str) -> bool {
    host.strip_prefix(prefix)
        .and_then(|h| h.strip_suffix(domain))
        .is_some_and(|n| n.chars().all(|c| c.is_ascii_digit()))
}

/// The `og:image` of a Tenor page, when it's a GIF on a `media*.tenor.com` host.
fn tenor_gif(html: &str) -> Option<String> {
    let url = og_image(html)?;
    let on_tenor = numbered_host(url.host_str()?, "media", ".tenor.com");
    (url.scheme() == "https" && on_tenor && url.path().ends_with(".gif")).then(|| url.to_string())
}

/// The GIF of a Tenor page link (`https://tenor.com/view/<slug>`), or `None` when the page has none.
#[tauri::command]
pub async fn resolve_tenor(state: State<'_, AppState>, slug: String) -> AppResult<Option<String>> {
    if !is_tenor_slug(&slug) {
        return Err(AppError::invalid_request("not a tenor link"));
    }
    let response = state.http.get(format!("https://tenor.com/view/{slug}")).timeout(TIMEOUT).send().await?;
    if !response.status().is_success() {
        return Ok(None);
    }
    let bytes = response.bytes().await?;
    if bytes.len() > MAX_PAGE_BYTES * 4 {
        return Ok(None);
    }
    Ok(tenor_gif(&String::from_utf8_lossy(&bytes)))
}

const GIF_PAGE: usize = 30;
const MAX_SCRIPT_BYTES: usize = 4 * 1024 * 1024;

/// A GIF in the picker: the link a click puts into the message and a small animated preview for the grid.
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct PickerGif {
    link: String,
    url: String,
    width: u32,
    height: u32,
}

/// One page of picker results; `next` is the `pos` of the following page, `None` at the end.
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct GifPage {
    gifs: Vec<PickerGif>,
    next: Option<String>,
}

/// The key giphy.com's own web client sends with its requests (public, no login), found once per session and kept here.
static GIPHY_KEY: tokio::sync::Mutex<Option<String>> = tokio::sync::Mutex::const_new(None);

/// The script chunks a giphy.com page loads.
fn giphy_scripts(html: &str) -> Vec<String> {
    let scripts = regex::Regex::new(r#"src="(/_next/static/chunks/[A-Za-z0-9_./-]+\.js)""#).expect("valid regex");
    let mut paths: Vec<String> = scripts.captures_iter(html).map(|c| c[1].to_string()).collect();
    paths.dedup();
    paths
}

/// The web client's `apiKey` in one of its script chunks (`apiUrl:"https://api.giphy.com/v1/",apiKey:"…"`).
fn giphy_key_in(script: &str) -> Option<String> {
    let key = regex::Regex::new(r#"apiUrl:"https://api\.giphy\.com/v1/",apiKey:"([A-Za-z0-9]{32})""#).expect("valid regex");
    key.captures(script).map(|c| c[1].to_string())
}

/// Reads the key out of giphy.com's own scripts, the way its pages get it; `None` when the site's layout has changed.
async fn find_giphy_key(http: &reqwest::Client) -> Option<String> {
    let page = http.get("https://giphy.com/").timeout(TIMEOUT).send().await.ok()?.text().await.ok()?;
    let paths = giphy_scripts(&page);
    for batch in paths.chunks(8) {
        let found = futures_util::future::join_all(batch.iter().map(|path| async move {
            let response = http.get(format!("https://giphy.com{path}")).timeout(TIMEOUT).send().await.ok()?;
            let bytes = response.bytes().await.ok().filter(|b| b.len() <= MAX_SCRIPT_BYTES)?;
            giphy_key_in(&String::from_utf8_lossy(&bytes))
        }))
        .await;
        if let Some(key) = found.into_iter().flatten().next() {
            return Some(key);
        }
    }
    None
}

/// The cached key, found first if needed; `refresh` forgets the cached one (Giphy changed it).
async fn giphy_key(http: &reqwest::Client, refresh: bool) -> Option<String> {
    let mut cached = GIPHY_KEY.lock().await;
    if refresh {
        *cached = None;
    }
    if cached.is_none() {
        *cached = find_giphy_key(http).await;
    }
    cached.clone()
}

/// The GIFs of a Giphy `data` array: the short Giphy link plus the `fixed_width` preview, skipping anything that isn't on a `media*.giphy.com` host.
fn giphy_gifs(body: &serde_json::Value) -> Vec<PickerGif> {
    let number = |v: &serde_json::Value| v.as_str().and_then(|s| s.parse().ok()).unwrap_or(0);
    body["data"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let id = item["id"].as_str().filter(|id| id.chars().all(|c| c.is_ascii_alphanumeric()))?;
            let preview = &item["images"]["fixed_width"];
            let url = reqwest::Url::parse(preview["url"].as_str()?).ok()?;
            let on_giphy = url.scheme() == "https" && numbered_host(url.host_str()?, "media", ".giphy.com");
            on_giphy.then(|| PickerGif {
                link: format!("https://giphy.com/gifs/{id}"),
                url: url.to_string(),
                width: number(&preview["width"]),
                height: number(&preview["height"]),
            })
        })
        .collect()
}

/// Giphy search for `query`, or what's trending when it's blank. `pos` is the offset into the results.
async fn giphy_page(http: &reqwest::Client, query: &str, pos: Option<&str>) -> AppResult<GifPage> {
    let offset: u32 = pos.and_then(|p| p.parse().ok()).unwrap_or(0);
    let (path, q) = if query.is_empty() { ("trending", None) } else { ("search", Some(query)) };
    // A refused key is looked up again once: Giphy may have changed it since it was cached.
    for refresh in [false, true] {
        let Some(key) = giphy_key(http, refresh).await else {
            break;
        };
        let mut request = http
            .get(format!("https://api.giphy.com/v1/gifs/{path}"))
            .query(&[("api_key", key.as_str()), ("rating", "pg"), ("limit", &GIF_PAGE.to_string()), ("offset", &offset.to_string())]);
        if let Some(q) = q {
            request = request.query(&[("q", q)]);
        }
        let response = request.timeout(TIMEOUT).send().await?;
        if matches!(response.status().as_u16(), 401 | 403) {
            continue;
        }
        if !response.status().is_success() {
            break;
        }
        let body: serde_json::Value = response.json().await?;
        let count = body["data"].as_array().map_or(0, Vec::len);
        return Ok(GifPage { gifs: giphy_gifs(&body), next: (count > 0).then(|| (offset as usize + count).to_string()) });
    }
    Ok(GifPage { gifs: Vec::new(), next: None })
}

/// The API key and client name tenor.com's pages hand to their own scripts, kept for the session.
static TENOR_KEY: tokio::sync::Mutex<Option<(String, String)>> = tokio::sync::Mutex::const_new(None);

/// The key and client name in a tenor.com page: a base64 JSON blob in `<script id="data">` holds `API_V2_KEY` and `API_V2_CLIENT_KEY`.
fn tenor_key_in(html: &str) -> Option<(String, String)> {
    let tag = html.find("<script id=\"data\"")?;
    let start = html[tag..].find('>')? + tag + 1;
    let end = html[start..].find("</script>")? + start;
    let bytes = base64::engine::general_purpose::STANDARD.decode(html[start..end].trim()).ok()?;
    let config: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    let key = config["API_V2_KEY"]
        .as_str()
        .filter(|k| k.len() == 39 && k.starts_with("AIza") && k.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')))?;
    let client = config["API_V2_CLIENT_KEY"].as_str().filter(|c| (1..=40).contains(&c.len()) && c.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))?;
    Some((key.to_string(), client.to_string()))
}

/// The cached key and client name, read from tenor.com first if needed; `refresh` forgets the cached ones.
async fn tenor_key(http: &reqwest::Client, refresh: bool) -> Option<(String, String)> {
    let mut cached = TENOR_KEY.lock().await;
    if refresh {
        *cached = None;
    }
    if cached.is_none() {
        let response = http.get("https://tenor.com/").timeout(TIMEOUT).send().await.ok()?;
        let bytes = response.bytes().await.ok().filter(|b| b.len() <= MAX_PAGE_BYTES * 4)?;
        *cached = tenor_key_in(&String::from_utf8_lossy(&bytes));
    }
    cached.clone()
}

/// The GIFs of a Tenor `results` array: the item page link plus the `tinygif` preview, skipping anything off tenor.com / `media*.tenor.com`.
fn tenor_gifs(body: &serde_json::Value) -> Vec<PickerGif> {
    body["results"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let link = reqwest::Url::parse(item["itemurl"].as_str()?).ok()?;
            let slug = link.path().strip_prefix("/view/")?;
            if link.scheme() != "https" || link.host_str() != Some("tenor.com") || !is_tenor_slug(slug) {
                return None;
            }
            let preview = &item["media_formats"]["tinygif"];
            let url = reqwest::Url::parse(preview["url"].as_str()?).ok()?;
            if url.scheme() != "https" || !numbered_host(url.host_str()?, "media", ".tenor.com") {
                return None;
            }
            let dim = |i: usize| preview["dims"][i].as_u64().and_then(|n| u32::try_from(n).ok()).unwrap_or(0);
            Some(PickerGif { link: link.to_string(), url: url.to_string(), width: dim(0), height: dim(1) })
        })
        .collect()
}

/// Tenor search for `query`, or what's featured when it's blank. `pos` is Tenor's cursor for the next page.
async fn tenor_page(http: &reqwest::Client, query: &str, pos: Option<&str>) -> AppResult<GifPage> {
    let path = if query.is_empty() { "featured" } else { "search" };
    for refresh in [false, true] {
        let Some((key, client)) = tenor_key(http, refresh).await else {
            break;
        };
        let mut request = http.get(format!("https://tenor.googleapis.com/v2/{path}")).query(&[
            ("key", key.as_str()),
            ("client_key", client.as_str()),
            ("limit", &GIF_PAGE.to_string()),
            ("contentfilter", "medium"),
            ("media_filter", "tinygif"),
        ]);
        if !query.is_empty() {
            request = request.query(&[("q", query)]);
        }
        if let Some(pos) = pos.filter(|p| !p.is_empty()) {
            request = request.query(&[("pos", pos)]);
        }
        let response = request.timeout(TIMEOUT).send().await?;
        if matches!(response.status().as_u16(), 400 | 401 | 403) {
            continue;
        }
        if !response.status().is_success() {
            break;
        }
        let body: serde_json::Value = response.json().await?;
        let next = body["next"].as_str().filter(|n| !n.is_empty()).map(str::to_string);
        return Ok(GifPage { gifs: tenor_gifs(&body), next });
    }
    Ok(GifPage { gifs: Vec::new(), next: None })
}

/// Both sources' GIFs in one list, one from each in turn so each keeps its own relevance order, without repeats.
fn interleave(first: Vec<PickerGif>, second: Vec<PickerGif>) -> Vec<PickerGif> {
    let mut first = first.into_iter();
    let mut second = second.into_iter();
    let mut seen = std::collections::HashSet::new();
    let mut merged = Vec::new();
    loop {
        let (a, b) = (first.next(), second.next());
        if a.is_none() && b.is_none() {
            return merged;
        }
        merged.extend(a.into_iter().chain(b).filter(|gif| seen.insert(gif.link.clone())));
    }
}

/// The two sources' cursors in `pos` (`{"giphy":…,"tenor":…}`): `None` is the first page for both, a `null` cursor means that source has no more.
fn source_cursors(pos: Option<&str>) -> (bool, Option<String>, bool, Option<String>) {
    let Some(value) = pos.and_then(|p| serde_json::from_str::<serde_json::Value>(p).ok()) else {
        return (true, None, true, None);
    };
    let cursor = |name: &str| value[name].as_str().map(str::to_string);
    (cursor("giphy").is_some(), cursor("giphy"), cursor("tenor").is_some(), cursor("tenor"))
}

/// Search of Giphy and Tenor together (trending of both when `query` is blank), their results interleaved.
/// `pos` carries both sources' cursors; a source that fails or has run out is left out instead of failing the whole search.
#[tauri::command]
pub async fn gif_search(state: State<'_, AppState>, query: String, pos: Option<String>) -> AppResult<GifPage> {
    let query = query.trim();
    if query.chars().count() > 100 || pos.as_deref().is_some_and(|p| p.len() > 256) {
        return Err(AppError::invalid_request("search is too long"));
    }
    let (use_giphy, giphy_pos, use_tenor, tenor_pos) = source_cursors(pos.as_deref());
    let (giphy, tenor) = tokio::join!(
        async {
            match use_giphy {
                true => giphy_page(&state.http, query, giphy_pos.as_deref()).await.ok(),
                false => None,
            }
        },
        async {
            match use_tenor {
                true => tenor_page(&state.http, query, tenor_pos.as_deref()).await.ok(),
                false => None,
            }
        }
    );
    let next = (giphy.as_ref().is_some_and(|p| p.next.is_some()) || tenor.as_ref().is_some_and(|p| p.next.is_some()))
        .then(|| serde_json::json!({ "giphy": giphy.as_ref().and_then(|p| p.next.clone()), "tenor": tenor.as_ref().and_then(|p| p.next.clone()) }).to_string());
    let gifs = interleave(giphy.map(|p| p.gifs).unwrap_or_default(), tenor.map(|p| p.gifs).unwrap_or_default());
    Ok(GifPage { gifs, next })
}

const MAX_CARD_BYTES: usize = 8 * 1024 * 1024;

/// Whether a link is one of Kick's collectible card pictures (https://ext.cdn.kick.com/chat/emotes/cards/… or …/chat/badges/cards/…).
fn is_card_url(url: &reqwest::Url) -> bool {
    let path = url.path();
    // `/placeholder/`: the XP picture of a watch-time prize (Weekly Reward).
    let card = url.host_str() == Some("ext.cdn.kick.com")
        && (path.starts_with("/chat/emotes/cards/") || path.starts_with("/chat/badges/cards/") || path.starts_with("/placeholder/"));
    // Event box prizes (GTA VI, …) come with only a picture there: `winner.thumbnail_url`.
    let event_prize = url.host_str() == Some("content.kick.com") && path.starts_with("/public/rewards/thumbnails/");
    url.scheme() == "https" && (card || event_prize) && !path.contains("..")
}

/// The bytes of a collectible card picture. Kick's card host sends no CORS headers, so the page cannot draw the pictures into WebGL
/// (the 3D daily case); the native layer fetches them instead. Only card pictures are fetched, and only images come back.
#[tauri::command]
pub async fn fetch_card_image(state: State<'_, AppState>, url: String) -> AppResult<tauri::ipc::Response> {
    let url = reqwest::Url::parse(&url).map_err(|_| AppError::invalid_request("not a card picture"))?;
    if !is_card_url(&url) {
        return Err(AppError::invalid_request("not a card picture"));
    }
    image_bytes(state.http.get(url).timeout(TIMEOUT).send().await?, MAX_CARD_BYTES).await
}

/// Whether a link is a Discord attachment picture (not a GIF): its signed link expires, so SidePicker copies the picture to the uploader.
fn is_discord_image_url(url: &reqwest::Url) -> bool {
    let path = url.path().to_ascii_lowercase();
    url.scheme() == "https"
        && matches!(url.host_str(), Some("cdn.discordapp.com" | "media.discordapp.net"))
        && path.starts_with("/attachments/")
        && !path.contains("..")
        && [".png", ".jpg", ".jpeg", ".webp"].iter().any(|ext| path.ends_with(ext))
}

/// The bytes of a Discord attachment picture. Discord's CDN is fetched natively so the page does not depend on its CORS headers;
/// only attachment pictures are fetched, and only images come back.
#[tauri::command]
pub async fn fetch_discord_image(state: State<'_, AppState>, url: String) -> AppResult<tauri::ipc::Response> {
    let url = reqwest::Url::parse(&url).map_err(|_| AppError::invalid_request("not a Discord picture"))?;
    if !is_discord_image_url(&url) {
        return Err(AppError::invalid_request("not a Discord picture"));
    }
    image_bytes(state.http.get(url).timeout(TIMEOUT).send().await?, MAX_CARD_BYTES).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_preview_image() {
        let html = r#"<img src="/images/logo.png"><img src="/shots/2026/10/06/PL22.png" class="outline" data-original="/images/blank.png" id="preview" alt="x" width="2141">"#;
        assert_eq!(preview_src(html).as_deref(), Some("/shots/2026/10/06/PL22.png"));
    }

    #[test]
    fn rejects_other_paths() {
        assert_eq!(preview_src(r#"<img src="https://evil.example/x.png" id="preview">"#), None);
        assert_eq!(preview_src(r#"<img src="/shots/../secret" id="preview">"#), None);
        assert_eq!(preview_src(r#"<img src="/images/a.png">"#), None);
    }

    #[test]
    fn only_shots_are_ctrlv_pictures() {
        assert!(is_shot_path("/shots/2026/10/06/PL22.png"));
        assert!(!is_shot_path("/shots/../secret"));
        assert!(!is_shot_path("/images/a.png"));
        assert!(!is_shot_path("/shots/a.png?x=@evil.example"));
    }

    #[test]
    fn only_discord_attachment_images_are_fetched() {
        let ok = |u: &str| super::is_discord_image_url(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://cdn.discordapp.com/attachments/1/2/cat.png?ex=1&is=2&hm=3"));
        assert!(ok("https://media.discordapp.net/attachments/1/2/c.jpeg"));
        assert!(ok("https://cdn.discordapp.com/attachments/1/2/c.WEBP"));
        assert!(!ok("http://cdn.discordapp.com/attachments/1/2/cat.png"));
        assert!(!ok("https://evil.example/attachments/1/2/cat.png"));
        assert!(!ok("https://cdn.discordapp.com/avatars/1/cat.png"));
        assert!(!ok("https://cdn.discordapp.com/attachments/../x/cat.png"));
        assert!(!ok("https://cdn.discordapp.com/attachments/1/2/cat.gif"));
    }

    #[test]
    fn finds_the_tenor_gif() {
        let html = r#"<meta property="og:image" content="https://media1.tenor.com/m/7GtPTxJ5VCIAAAAC/x.gif"><meta property="og:video" content="https://media.tenor.com/a.mp4">"#;
        assert_eq!(tenor_gif(html).as_deref(), Some("https://media1.tenor.com/m/7GtPTxJ5VCIAAAAC/x.gif"));
        assert_eq!(tenor_gif(r#"<meta property="og:image" content="https://evil.example/x.gif">"#), None);
        assert_eq!(tenor_gif(r#"<meta property="og:image" content="https://media.tenor.com/x.png">"#), None);
    }

    #[test]
    fn finds_the_giphy_key() {
        let script = r#"let t={fourOhFourApiKey:"TestGiphyFourOhFourKeyAAAAAAAAAA",apiUrl:"https://api.giphy.com/v1/",apiKey:"TestGiphyWebKeyAAAAAAAAAAAAAAAAA",mobileApiKey:"TestGiphyMobileKeyAAAAAAAAAAAAAA"}"#;
        assert_eq!(giphy_key_in(script).as_deref(), Some("TestGiphyWebKeyAAAAAAAAAAAAAAAAA"));
        assert_eq!(giphy_key_in(r#"apiUrl:"https://evil.example/v1/",apiKey:"TestGiphyWebKeyAAAAAAAAAAAAAAAAA""#), None);
        let html = r#"<script src="/_next/static/chunks/3223-0e73.js" async></script><script src="https://evil.example/x.js"></script>"#;
        assert_eq!(giphy_scripts(html), vec!["/_next/static/chunks/3223-0e73.js".to_string()]);
    }

    #[test]
    fn interleaves_sources_without_repeats() {
        let gif = |link: &str| PickerGif { link: link.into(), url: String::new(), width: 0, height: 0 };
        let links = |gifs: Vec<PickerGif>| gifs.into_iter().map(|g| g.link).collect::<Vec<_>>();
        let merged = interleave(vec![gif("g1"), gif("g2"), gif("g3")], vec![gif("t1"), gif("g2")]);
        assert_eq!(links(merged), ["g1", "t1", "g2", "g3"]);
        assert!(interleave(Vec::new(), Vec::new()).is_empty());
    }

    #[test]
    fn reads_both_cursors() {
        assert_eq!(source_cursors(None), (true, None, true, None));
        assert_eq!(source_cursors(Some(r#"{"giphy":"30","tenor":null}"#)), (true, Some("30".into()), false, None));
        assert_eq!(source_cursors(Some("junk")), (true, None, true, None));
    }

    #[test]
    fn finds_the_tenor_key() {
        let config = r#"{"API_V2_KEY":"AIzaSyxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx","API_V2_CLIENT_KEY":"tenor_web"}"#;
        let encoded = base64::engine::general_purpose::STANDARD.encode(config);
        let html = format!(r#"<script id="data" type="text/x-cache" nonce="x">{encoded}</script>"#);
        assert_eq!(tenor_key_in(&html), Some(("AIzaSyxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx".to_string(), "tenor_web".to_string())));
        let bad = base64::engine::general_purpose::STANDARD.encode(r#"{"API_V2_KEY":"nope","API_V2_CLIENT_KEY":"tenor_web"}"#);
        assert_eq!(tenor_key_in(&format!(r#"<script id="data">{bad}</script>"#)), None);
        assert_eq!(tenor_key_in("<html></html>"), None);
    }

    #[test]
    fn reads_tenor_results() {
        let body = serde_json::json!({"results": [
            {"itemurl": "https://tenor.com/view/handshake-cat-meme-gif-3910325972591826807",
             "media_formats": {"tinygif": {"url": "https://media.tenor.com/NkREwRhR13cAAAAM/x.gif", "dims": [165, 299]}}},
            {"itemurl": "https://evil.example/view/a-gif-3910325972591826807",
             "media_formats": {"tinygif": {"url": "https://media.tenor.com/x.gif", "dims": [1, 1]}}},
            {"itemurl": "https://tenor.com/view/a-gif-3910325972591826807",
             "media_formats": {"tinygif": {"url": "https://evil.example/x.gif", "dims": [1, 1]}}}
        ]});
        let expected = PickerGif {
            link: "https://tenor.com/view/handshake-cat-meme-gif-3910325972591826807".into(),
            url: "https://media.tenor.com/NkREwRhR13cAAAAM/x.gif".into(),
            width: 165,
            height: 299,
        };
        assert_eq!(tenor_gifs(&body), vec![expected]);
    }

    #[test]
    fn reads_giphy_results() {
        let body = serde_json::json!({"data": [
            {"id": "abc123", "images": {"fixed_width": {"url": "https://media1.giphy.com/media/abc123/200w.gif", "width": "200", "height": "354"}}},
            {"id": "evil", "images": {"fixed_width": {"url": "https://evil.example/200w.gif", "width": "1", "height": "1"}}},
            {"id": "../x", "images": {"fixed_width": {"url": "https://media1.giphy.com/media/x/200w.gif"}}}
        ]});
        let gifs = giphy_gifs(&body);
        let expected = PickerGif { link: "https://giphy.com/gifs/abc123".into(), url: "https://media1.giphy.com/media/abc123/200w.gif".into(), width: 200, height: 354 };
        assert_eq!(gifs, vec![expected]);
        assert!(giphy_gifs(&serde_json::json!({})).is_empty());
    }

    #[test]
    fn validates_tenor_slugs() {
        assert!(is_tenor_slug("hello-gif-27184381"));
        assert!(!is_tenor_slug("hello-gif"));
        assert!(!is_tenor_slug("../x-27184381"));
    }

    #[test]
    fn validates_codes() {
        assert!(is_ctrlv_code("PL22"));
        assert!(!is_ctrlv_code("PL22/../x"));
        assert!(!is_ctrlv_code("a"));
    }

    #[test]
    fn only_kick_card_pictures_are_fetched() {
        let ok = |u: &str| super::is_card_url(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://ext.cdn.kick.com/chat/emotes/cards/4220acdf.png?width=320"));
        assert!(ok("https://ext.cdn.kick.com/chat/badges/cards/Flyby_Legendary_card_269efc31a8b9482da6df2b77747b29b9.png?width=320"));
        assert!(!ok("http://ext.cdn.kick.com/chat/emotes/cards/a.png"));
        assert!(!ok("https://files.kick.com/chat/emotes/cards/a.png"));
        assert!(!ok("https://ext.cdn.kick.com/other/a.png"));
        assert!(ok("https://content.kick.com/public/rewards/thumbnails/01a1c3e2-0fb0-70c0-8cc7-2ed50dc6ed7a.png"));
        assert!(!ok("https://content.kick.com/public/other/a.png"));
        assert!(ok("https://ext.cdn.kick.com/placeholder/placeholderxp.png?width=320"));
    }
}

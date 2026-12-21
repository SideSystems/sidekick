//! Animated chat emotes as still sprites, for WebKitGTK (Linux).
//!
//! WebKitGTK never ends the decoder thread of an animated `<img>`, nor frees its frames, whatever the cache settings
//! (measured 2026-12-15 on 2.54: 1,400+ threads and 3-6 GB within minutes on a busy chat; 532 threads and 5 GB after four
//! hours in the app, which then stuttered). A still image has no decoder thread. So the page asks `emote_sprite` about
//! an emote picture: a still one it draws as usual, an animated one it gets back as one still PNG of all its frames in a
//! grid (`emote://localhost/sprite/<host>/<path>`) plus their durations, and steps through them itself
//! (src/features/emotes/spriteClock.ts). Sprites are made once and kept, least recently used out first. Only the emote
//! CDNs are fetched.

use std::collections::HashMap;
use std::io::Cursor;
use std::sync::{Arc, LazyLock, Mutex};

use bytes::Bytes;
use image::codecs::gif::GifDecoder;
use image::codecs::png::{CompressionType, FilterType as PngFilter, PngDecoder, PngEncoder};
use image::codecs::webp::WebPDecoder;
use image::imageops::{self, FilterType};
use image::{AnimationDecoder, ExtendedColorType, Frame, ImageDecoder, ImageEncoder, ImageFormat, RgbaImage};
use serde::Serialize;
use tauri::http::{header, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime, State};
use tokio::sync::OnceCell;

use crate::AppState;

pub const SCHEME: &str = "emote";
const SPRITE_PREFIX: &str = "/sprite/";

/// Emote CDNs.
const HOSTS: &[&str] = &["cdn.7tv.app", "files.kick.com", "cdn.betterttv.net", "cdn.frankerfacez.com", "static-cdn.jtvnw.net"];
/// Encoded sprites kept: a few thousand emotes. Their decoded pixels live in the web process, not here.
const CAPACITY_BYTES: usize = 96 * 1024 * 1024;
/// Larger downloads aren't emotes.
const MAX_IMAGE_BYTES: usize = 8 * 1024 * 1024;
/// Larger pictures aren't emotes either (and would take too much memory to decode).
const MAX_SOURCE_SIDE: u32 = 2048;
/// Frame height in the sprite: twice chat's emote height, and the tooltip's at 1x. Taller pictures are scaled down.
const FRAME_HEIGHT: u32 = 64;
const MAX_FRAME_WIDTH: u32 = 256;
/// Frames read at most, and kept at most (longer animations keep every n-th frame, shown for the whole group's time).
const MAX_DECODED_FRAMES: usize = 1000;
const MAX_SPRITE_FRAMES: usize = 300;

static CACHE: LazyLock<Cache> = LazyLock::new(|| Cache::new(CAPACITY_BYTES));

/// What the page needs to draw an emote picture.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum SpriteInfo {
    /// Not animated: the page draws the picture itself.
    Static,
    /// Frames left to right, then the next row, each `width` × `height` sprite pixels, shown `durations` ms each.
    Animated { sprite: String, width: u32, height: u32, columns: u32, durations: Vec<u32> },
}

#[derive(Clone, Debug, PartialEq)]
pub struct Sprite {
    pub info: SpriteInfo,
    /// The PNG for an animated picture; empty for a still one.
    pub png: Bytes,
}

/// The emote CDN address for a path `/<host>/<path>`, or None for anything else.
pub fn upstream_url(path: &str) -> Option<String> {
    let (host, rest) = path.strip_prefix('/')?.split_once('/')?;
    let safe = !rest.is_empty()
        && !rest.contains("..")
        && rest.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '/' | '.' | '-' | '_'));
    (HOSTS.contains(&host) && safe).then(|| format!("https://{host}/{rest}"))
}

/// The emote CDN address the page gave, if it is one exactly (no query, port or credentials).
fn allowed_url(url: &str) -> Option<String> {
    let rest = url.strip_prefix("https://")?;
    upstream_url(&format!("/{rest}")).filter(|upstream| upstream == url)
}

fn sprite_url(upstream: &str) -> String {
    let rest = upstream.strip_prefix("https://").unwrap_or(upstream);
    format!("{SCHEME}://localhost{SPRITE_PREFIX}{rest}")
}

struct Slot {
    sprite: Sprite,
    used: u64,
}

#[derive(Default)]
struct Inner {
    slots: HashMap<String, Slot>,
    total: usize,
    clock: u64,
    /// Sprites being made: a burst of the same new emote waits for one instead of each making its own.
    pending: HashMap<String, Arc<OnceCell<Option<Sprite>>>>,
}

pub struct Cache {
    capacity: usize,
    inner: Mutex<Inner>,
}

/// Bytes a kept sprite counts for: its PNG and a little for the rest.
fn weight(sprite: &Sprite) -> usize {
    sprite.png.len() + 64
}

impl Cache {
    pub fn new(capacity: usize) -> Self {
        Self { capacity, inner: Mutex::new(Inner::default()) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub fn get(&self, url: &str) -> Option<Sprite> {
        let mut inner = self.lock();
        inner.clock += 1;
        let now = inner.clock;
        let slot = inner.slots.get_mut(url)?;
        slot.used = now;
        Some(slot.sprite.clone())
    }

    /// Keeps the sprite, dropping the least recently used ones beyond the capacity.
    pub fn put(&self, url: String, sprite: Sprite) {
        let size = weight(&sprite);
        if size > self.capacity {
            return;
        }
        let mut inner = self.lock();
        inner.clock += 1;
        let used = inner.clock;
        if let Some(old) = inner.slots.insert(url, Slot { sprite, used }) {
            inner.total -= weight(&old.sprite);
        }
        inner.total += size;
        while inner.total > self.capacity {
            let Some(oldest) = inner.slots.iter().min_by_key(|(_, slot)| slot.used).map(|(url, _)| url.clone()) else { break };
            if let Some(slot) = inner.slots.remove(&oldest) {
                inner.total -= weight(&slot.sprite);
            }
        }
    }

    /// The kept sprite, or `make`'s, shared by every caller that asks while it runs. Failures aren't kept.
    pub async fn load<F, Fut>(&self, url: &str, make: F) -> Option<Sprite>
    where
        F: FnOnce() -> Fut,
        Fut: std::future::Future<Output = Option<Sprite>>,
    {
        if let Some(sprite) = self.get(url) {
            return Some(sprite);
        }
        let cell = self.lock().pending.entry(url.to_string()).or_default().clone();
        let result = cell
            .get_or_init(|| async {
                let made = make().await;
                if let Some(sprite) = &made {
                    self.put(url.to_string(), sprite.clone());
                }
                made
            })
            .await
            .clone();
        let mut inner = self.lock();
        if inner.pending.get(url).is_some_and(|pending| Arc::ptr_eq(pending, &cell)) {
            inner.pending.remove(url);
        }
        result
    }

    #[cfg(test)]
    fn total(&self) -> usize {
        self.lock().total
    }
}

/// How long a frame shows, as browsers do it: GIFs saying 10 ms or less mean 100 ms, and nothing is shorter than 20 ms.
fn frame_ms(frame: &Frame) -> u32 {
    let (numer, denom) = frame.delay().numer_denom_ms();
    let ms = numer.checked_div(denom).unwrap_or(0);
    if ms <= 10 {
        100
    } else {
        ms.max(20)
    }
}

/// The frame scaled to fit `FRAME_HEIGHT` × `MAX_FRAME_WIDTH`; smaller ones stay as they are.
fn fit(image: RgbaImage) -> RgbaImage {
    let (w, h) = image.dimensions();
    let scale = (FRAME_HEIGHT as f64 / h as f64).min(MAX_FRAME_WIDTH as f64 / w as f64);
    if scale >= 1.0 {
        return image;
    }
    let nw = ((w as f64 * scale).round() as u32).max(1);
    let nh = ((h as f64 * scale).round() as u32).max(1);
    imageops::resize(&image, nw, nh, FilterType::Triangle)
}

/// Frames scaled down as they are read, with their durations; None when the picture isn't an animation.
fn read_frames<'a>(frames: image::Frames<'a>) -> Option<Vec<(RgbaImage, u32)>> {
    let mut out = Vec::new();
    for frame in frames.take(MAX_DECODED_FRAMES) {
        let frame = frame.ok()?;
        let ms = frame_ms(&frame);
        out.push((fit(frame.into_buffer()), ms));
    }
    (out.len() >= 2).then_some(out)
}

fn small_enough((w, h): (u32, u32)) -> bool {
    w > 0 && h > 0 && w <= MAX_SOURCE_SIDE && h <= MAX_SOURCE_SIDE
}

/// The frames of an animated GIF, WebP or APNG; None for anything else (a still picture, or one that can't be read).
fn animation_frames(bytes: &[u8]) -> Option<Vec<(RgbaImage, u32)>> {
    match image::guess_format(bytes).ok()? {
        ImageFormat::Gif => {
            let decoder = GifDecoder::new(Cursor::new(bytes)).ok()?;
            small_enough(decoder.dimensions()).then_some(())?;
            read_frames(decoder.into_frames())
        }
        ImageFormat::WebP => {
            let decoder = WebPDecoder::new(Cursor::new(bytes)).ok()?;
            (small_enough(decoder.dimensions()) && decoder.has_animation()).then_some(())?;
            read_frames(decoder.into_frames())
        }
        ImageFormat::Png => {
            let decoder = PngDecoder::new(Cursor::new(bytes)).ok()?;
            (small_enough(decoder.dimensions()) && decoder.is_apng().ok()?).then_some(())?;
            read_frames(decoder.apng().ok()?.into_frames())
        }
        _ => None,
    }
}

/// At most `MAX_SPRITE_FRAMES`: every n-th frame, shown for its whole group's time.
fn thin(frames: Vec<(RgbaImage, u32)>) -> Vec<(RgbaImage, u32)> {
    if frames.len() <= MAX_SPRITE_FRAMES {
        return frames;
    }
    let group = frames.len().div_ceil(MAX_SPRITE_FRAMES);
    let mut out = Vec::with_capacity(MAX_SPRITE_FRAMES);
    let mut frames = frames.into_iter().peekable();
    while let Some((image, ms)) = frames.next() {
        let mut total = ms;
        for _ in 1..group {
            match frames.next() {
                Some((_, more)) => total += more,
                None => break,
            }
        }
        out.push((image, total));
    }
    out
}

/// The sprite for a downloaded picture: still, or its frames in a grid. None when it can't be read at all.
pub fn make_sprite(bytes: &[u8], upstream: &str) -> Option<Sprite> {
    let Some(frames) = animation_frames(bytes) else {
        image::guess_format(bytes).ok()?;
        return Some(Sprite { info: SpriteInfo::Static, png: Bytes::new() });
    };
    let frames = thin(frames);
    // Frames of one animation share a size; the first decides should one differ.
    let (width, height) = frames[0].0.dimensions();
    let count = frames.len() as u32;
    let columns = (count as f64).sqrt().ceil() as u32;
    let rows = count.div_ceil(columns);
    let mut sheet = RgbaImage::new(width * columns, height * rows);
    let mut durations = Vec::with_capacity(frames.len());
    for (i, (image, ms)) in frames.into_iter().enumerate() {
        let image = if image.dimensions() == (width, height) { image } else { imageops::resize(&image, width, height, FilterType::Triangle) };
        let i = i as u32;
        imageops::replace(&mut sheet, &image, ((i % columns) * width) as i64, ((i / columns) * height) as i64);
        durations.push(ms);
    }
    let mut png = Vec::new();
    PngEncoder::new_with_quality(&mut png, CompressionType::Fast, PngFilter::Adaptive)
        .write_image(sheet.as_raw(), sheet.width(), sheet.height(), ExtendedColorType::Rgba8)
        .ok()?;
    Some(Sprite { info: SpriteInfo::Animated { sprite: sprite_url(upstream), width, height, columns, durations }, png: Bytes::from(png) })
}

async fn download(http: &reqwest::Client, url: &str) -> Option<Bytes> {
    let response = http.get(url).send().await.ok()?.error_for_status().ok()?;
    let is_image = response.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("image/"));
    if !is_image || response.content_length().is_some_and(|len| len > MAX_IMAGE_BYTES as u64) {
        return None;
    }
    let bytes = response.bytes().await.ok()?;
    (bytes.len() <= MAX_IMAGE_BYTES).then_some(bytes)
}

async fn load_sprite(http: reqwest::Client, upstream: String) -> Option<Sprite> {
    CACHE
        .load(&upstream, || async {
            let bytes = download(&http, &upstream).await?;
            let source = upstream.clone();
            tauri::async_runtime::spawn_blocking(move || make_sprite(&bytes, &source)).await.ok()?
        })
        .await
}

/// How the page should draw the emote picture at `url` (an emote CDN address).
#[tauri::command]
pub async fn emote_sprite(state: State<'_, AppState>, url: String) -> Result<SpriteInfo, String> {
    let upstream = allowed_url(&url).ok_or("not an emote picture")?;
    load_sprite(state.http.clone(), upstream).await.map(|sprite| sprite.info).ok_or_else(|| "could not read the emote".into())
}

/// The answer to an `emote://localhost/sprite/<host>/<path>` request: the sprite's PNG (made again if it was dropped).
pub async fn respond<R: Runtime>(app: &AppHandle<R>, path: &str) -> Response<Vec<u8>> {
    let status = |code: StatusCode| Response::builder().status(code).body(Vec::new()).expect("static response");
    let Some(upstream) = path.strip_prefix(SPRITE_PREFIX.trim_end_matches('/')).and_then(upstream_url) else {
        return status(StatusCode::NOT_FOUND);
    };
    let http = app.state::<AppState>().http.clone();
    match load_sprite(http, upstream).await {
        Some(Sprite { png, .. }) if !png.is_empty() => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, "image/png")
            .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
            .body(png.to_vec())
            .unwrap_or_else(|_| status(StatusCode::INTERNAL_SERVER_ERROR)),
        Some(_) => status(StatusCode::NOT_FOUND),
        None => status(StatusCode::BAD_GATEWAY),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::codecs::gif::GifEncoder;
    use image::{Delay, Rgba};
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn sprite(size: usize) -> Sprite {
        Sprite { info: SpriteInfo::Static, png: Bytes::from(vec![0u8; size]) }
    }

    fn gif(frames: &[(u32, u32, u32)]) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut encoder = GifEncoder::new(&mut out);
            encoder.set_repeat(image::codecs::gif::Repeat::Infinite).unwrap();
            for (i, &(w, h, ms)) in frames.iter().enumerate() {
                let image = RgbaImage::from_pixel(w, h, Rgba([i as u8 * 40, 0, 0, 255]));
                encoder.encode_frame(Frame::from_parts(image, 0, 0, Delay::from_numer_denom_ms(ms, 1))).unwrap();
            }
        }
        out
    }

    #[test]
    fn upstream_url_maps_emote_cdns_only() {
        assert_eq!(upstream_url("/cdn.7tv.app/emote/01FHPD/2x.webp").as_deref(), Some("https://cdn.7tv.app/emote/01FHPD/2x.webp"));
        assert_eq!(upstream_url("/files.kick.com/emotes/37226/fullsize").as_deref(), Some("https://files.kick.com/emotes/37226/fullsize"));
        assert_eq!(upstream_url("/evil.example/emote/1x.webp"), None);
        assert_eq!(upstream_url("/cdn.7tv.app/../secret"), None);
        assert_eq!(upstream_url("/cdn.7tv.app/emote/a%2F..%2Fb"), None);
        assert_eq!(upstream_url("/cdn.7tv.app/"), None);
        assert_eq!(upstream_url("/cdn.7tv.app@evil.example/x"), None);
    }

    #[test]
    fn allowed_url_takes_plain_emote_cdn_addresses_only() {
        assert_eq!(allowed_url("https://cdn.7tv.app/emote/x/2x.webp").as_deref(), Some("https://cdn.7tv.app/emote/x/2x.webp"));
        assert_eq!(allowed_url("http://cdn.7tv.app/emote/x/2x.webp"), None);
        assert_eq!(allowed_url("https://cdn.7tv.app/emote/x/2x.webp?a=1"), None);
        assert_eq!(allowed_url("https://cdn.7tv.app:444/emote/x/2x.webp"), None);
        assert_eq!(allowed_url("https://user@cdn.7tv.app/emote/x"), None);
        assert_eq!(allowed_url("https://evil.example/x"), None);
    }

    #[test]
    fn animated_gif_becomes_a_grid_with_browser_durations() {
        let made = make_sprite(&gif(&[(32, 16, 50), (32, 16, 0), (32, 16, 200)]), "https://cdn.7tv.app/emote/x/1x.gif").unwrap();
        let SpriteInfo::Animated { sprite, width, height, columns, durations } = made.info else { panic!("not animated") };
        assert_eq!(sprite, "emote://localhost/sprite/cdn.7tv.app/emote/x/1x.gif");
        assert_eq!((width, height, columns), (32, 16, 2));
        assert_eq!(durations, vec![50, 100, 200]);
        let sheet = image::load_from_memory(&made.png).unwrap();
        assert_eq!((sheet.width(), sheet.height()), (64, 32));
    }

    #[test]
    fn tall_frames_are_scaled_to_the_frame_height() {
        let made = make_sprite(&gif(&[(256, 128, 50), (256, 128, 50)]), "https://cdn.7tv.app/emote/x/4x.gif").unwrap();
        let SpriteInfo::Animated { width, height, .. } = made.info else { panic!("not animated") };
        assert_eq!((width, height), (128, 64));
    }

    #[test]
    fn still_pictures_stay_pictures_and_junk_is_refused() {
        let still = make_sprite(&gif(&[(16, 16, 50)]), "https://cdn.7tv.app/emote/x/1x.gif").unwrap();
        assert_eq!(still.info, SpriteInfo::Static);
        assert!(still.png.is_empty());
        assert_eq!(make_sprite(b"<html>not an image</html>", "https://cdn.7tv.app/x"), None);
    }

    #[test]
    fn long_animations_keep_every_nth_frame_for_the_same_time() {
        let frames: Vec<_> = (0..(MAX_SPRITE_FRAMES * 2 + 1)).map(|_| (RgbaImage::new(1, 1), 10)).collect();
        let thinned = thin(frames);
        assert!(thinned.len() <= MAX_SPRITE_FRAMES);
        assert_eq!(thinned.iter().map(|(_, ms)| ms).sum::<u32>(), ((MAX_SPRITE_FRAMES * 2 + 1) * 10) as u32);
    }

    #[test]
    fn put_drops_least_recently_used_beyond_capacity() {
        let cache = Cache::new(300);
        cache.put("a".into(), sprite(40));
        cache.put("b".into(), sprite(40));
        assert!(cache.get("a").is_some()); // b is now the oldest
        cache.put("c".into(), sprite(100));
        assert!(cache.get("b").is_none());
        assert!(cache.get("a").is_some() && cache.get("c").is_some());
        assert_eq!(cache.total(), 40 + 64 + 100 + 64);
    }

    #[tokio::test]
    async fn load_makes_once_and_keeps_failures_out() {
        let cache = Cache::new(10_000);
        let calls = AtomicUsize::new(0);
        let make = || async {
            calls.fetch_add(1, Ordering::SeqCst);
            tokio::task::yield_now().await;
            Some(sprite(5))
        };
        let (first, second) = tokio::join!(cache.load("u", make), cache.load("u", make));
        assert_eq!(first, Some(sprite(5)));
        assert_eq!(second, Some(sprite(5)));
        assert_eq!(cache.load("u", make).await, Some(sprite(5)));
        assert_eq!(calls.load(Ordering::SeqCst), 1);

        assert_eq!(cache.load("bad", || async { None }).await, None);
        assert_eq!(cache.load("bad", || async { Some(sprite(1)) }).await, Some(sprite(1)));
    }
}


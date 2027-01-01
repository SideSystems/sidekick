//! Finite media (recordings and clips from Kick and Twitch), which mpv opens by itself: it needs no loader, only the address of one variant.
//! Which addresses are allowed, which variant to take, what mpv has to be told before it loads one, and what a file's
//! state means. `player/file.rs` puts it to work. URLs are never logged: they are signed.

use std::path::Path;
use std::time::{Duration, Instant};

use reqwest::Url;

use super::hls::loader::{fetch_text, HLS_HTTP};
use super::hls::playlist::{parse_master, PlaylistError, Variant};
use super::loop_range::{loop_properties, LoopRange};
use super::mpv::MpvState;

/// Two stalls this close together: the variant is more than the connection can take.
const STALL_WINDOW: Duration = Duration::from_secs(60);
/// mpv starts playing with next to nothing buffered. Its first buffering this soon after an open or a seek belongs to that.
const SETTLE: Duration = Duration::from_secs(10);
/// Where distributions keep the CA certificates. The AppImage's TLS library may look elsewhere.
const CA_FILES: [&str; 3] = [
    "/etc/ssl/certs/ca-certificates.crt",
    "/etc/pki/tls/certs/ca-bundle.crt",
    "/etc/ssl/ca-bundle.pem",
];

const KICK_CLIP_HOST: &str = "clips.kick.com";
const TWITCH_CLIP_HOST: &str = "d1ndex63qxojbr.cloudfront.net";

/// `raw` if it is a clip, a Twitch recording's master playlist, or a Kick recording's playlist: the signed manifest, or one
/// in the recordings' folder on Kick's CDN.
pub fn allowed_file_url(raw: &str) -> Option<Url> {
    let known = |url: &Url| crate::kick::is_signed_recording(url) || is_clip(url) || crate::twitch::is_vod_master(url);
    if let Some(url) = Url::parse(raw).ok().filter(known) {
        return Some(url);
    }
    // That one allows live playlists too.
    crate::kick::validate_playlist_url(raw)
        .ok()
        .filter(|url| url.host_str() == Some(crate::kick::RECORDING_HOST))
}

fn is_clip(url: &Url) -> bool {
    url.scheme() == "https"
        && match url.host_str() {
            Some(KICK_CLIP_HOST | TWITCH_CLIP_HOST | crate::medal::CDN_HOST) => true,
            // What the clip editor shows before the clip is made.
            Some(crate::kick::RECORDING_HOST) => url.path().contains("/clip_"),
            _ => false,
        }
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && (url.path().ends_with(".m3u8") || !has_variants(url))
}

/// Whether `url` is a playlist, which may name variants. An mp4 is played as it is.
fn has_variants(url: &Url) -> bool {
    !url.path().ends_with(".mp4")
}

/// The variants of the recording or clip at `url`, best first; none when `url` is to be played as it is: a media playlist,
/// or an mp4.
pub async fn fetch_variants(url: &Url) -> Result<Vec<Variant>, String> {
    if !has_variants(url) {
        return Ok(Vec::new());
    }
    let client = HLS_HTTP.as_ref().map_err(Clone::clone)?;
    let (text, base) = fetch_text(client, url).await.map_err(|e| format!("playlist: {e:?}"))?;
    match parse_master(&text, &base) {
        Ok(variants) => Ok(variants),
        Err(PlaylistError::NoVariants) => Ok(Vec::new()),
        Err(e) => Err(format!("playlist: {e}")),
    }
}

/// The variant to play, as an index into `variants` (tallest first, not empty). `preference`: a height, taking the
/// closest below; `None` is automatic: the best one, but none before `cap`.
pub fn pick_variant(variants: &[Variant], preference: Option<u32>, cap: Option<usize>) -> usize {
    let last = variants.len().saturating_sub(1);
    match preference {
        Some(height) => variants.iter().position(|v| v.height <= height).unwrap_or(last),
        None => cap.unwrap_or(0).min(last),
    }
}

/// Where a file continues when another variant replaces it, and whether paused. `start_s`: where it was last told to be,
/// for when mpv has no position yet.
pub fn reload_plan(state: &MpvState, start_s: f64) -> (f64, bool) {
    (state.time_pos.unwrap_or(start_s), state.paused.unwrap_or(false))
}

/// The system's CA certificates.
pub fn ca_file() -> Option<&'static str> {
    CA_FILES.into_iter().find(|path| Path::new(path).exists())
}

/// What mpv must know before it loads a file: properties, since `loadfile`'s options argument moved in mpv 0.38.
/// [`live_properties`] takes all of it back.
pub fn file_properties(start_s: f64, ca_file: Option<&str>) -> Vec<(&'static str, String)> {
    let mut list = vec![
        ("rebase-start-time", "yes".into()),
        ("start", start_s.to_string()),
        ("hr-seek", "yes".into()),
        ("user-agent", crate::kick::USER_AGENT.into()),
        ("tls-verify", "yes".into()),
        // Only lavf reads the playlist. Where it gives up, mpv would play the segments as files of their own, without the
        // whitelist below.
        ("demuxer", "lavf".into()),
        // No full guarantee: a redirect from https to http is followed all the same, and no option of mpv's stops that.
        // Accepted, since only Kick's or Twitch's CDN could send one.
        ("demuxer-lavf-o", "protocol_whitelist=[https,tls,tcp,crypto]".into()),
    ];
    if let Some(path) = ca_file {
        list.push(("tls-ca-file", path.into()));
    }
    list
}

/// What a live stream needs, as the core may have played a file before: each of [`file_properties`]' values as a new core
/// has it (`mpv_options`, else mpv's default), and no loop.
pub fn live_properties() -> Vec<(&'static str, String)> {
    let mut list = vec![
        ("rebase-start-time", "no".into()),
        ("start", "none".into()),
        ("hr-seek", "default".into()),
        ("user-agent", "libmpv".into()),
        // mpv 0.37's default is "no"; the loader does the live requests, so nothing depends on it.
        ("tls-verify", "yes".into()),
        ("tls-ca-file", String::new()),
        ("demuxer", String::new()),
        ("demuxer-lavf-o", String::new()),
    ];
    list.extend(loop_properties(&LoopRange::None));
    list
}

/// Tells when a variant stalls too often.
#[derive(Debug, Default)]
pub struct StallGuard {
    last: Option<Instant>,
}

impl StallGuard {
    /// Playback stalled `now`. Whether that is the second time within a minute; counting then starts over.
    pub fn stalled(&mut self, now: Instant) -> bool {
        let again = self.last.is_some_and(|last| now.saturating_duration_since(last) <= STALL_WINDOW);
        self.last = (!again).then_some(now);
        again
    }
}

/// What a file's state calls for.
#[derive(Debug, PartialEq, Eq)]
pub enum FileNews {
    /// It played to its end. Once per file.
    Ended,
    /// It stalls too often for the variant it plays.
    TooSlow,
}

/// Follows the states of one file.
#[derive(Debug)]
pub struct FileWatch {
    stalls: StallGuard,
    buffering: bool,
    /// Since when a buffering is no stall: the last open or seek, until its first buffering.
    settling: Option<Instant>,
    ended: bool,
}

impl FileWatch {
    pub fn new(now: Instant) -> Self {
        Self { stalls: StallGuard::default(), buffering: false, settling: Some(now), ended: false }
    }

    /// The same file starts over in another variant.
    pub fn reloaded(&mut self, now: Instant) {
        *self = Self { ended: self.ended, ..Self::new(now) };
    }

    /// The file has just been loaded, or was told to seek: the next buffering is no stall.
    pub fn expect_buffering(&mut self, now: Instant) {
        self.settling = Some(now);
    }

    pub fn observe(&mut self, state: &MpvState, now: Instant) -> Option<FileNews> {
        // Also a jump of mpv's own, back to the start of a loop.
        if state.seeking == Some(true) {
            self.settling = Some(now);
        }
        let buffering = state.paused_for_cache == Some(true) && state.paused != Some(true);
        let started = buffering && !self.buffering;
        self.buffering = buffering;
        if started {
            let expected = self.settling.take().is_some_and(|since| now.saturating_duration_since(since) <= SETTLE);
            if !expected && self.stalls.stalled(now) {
                return Some(FileNews::TooSlow);
            }
        }
        if state.eof_reached == Some(true) && !self.ended {
            self.ended = true;
            return Some(FileNews::Ended);
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn variants(heights: &[u32]) -> Vec<Variant> {
        heights
            .iter()
            .map(|&height| Variant {
                uri: Url::parse(&format!("https://stream.kick.com/{height}.m3u8")).unwrap(),
                bandwidth: u64::from(height) * 1000,
                height,
                fps: 30.0,
                name: format!("{height}p"),
            })
            .collect()
    }

    #[test]
    fn only_kick_recordings_are_opened() {
        for ok in [
            "https://web.kick.com/api/v1/stream/manifest.m3u8?init=x",
            "https://stream.kick.com/a/ivs/v1/1/c/media/hls/master.m3u8",
        ] {
            assert!(allowed_file_url(ok).is_some(), "{ok}");
        }
        for bad in [
            "http://stream.kick.com/a/media/hls/master.m3u8",
            "https://example.com/media/hls/master.m3u8",
            "file:///etc/passwd",
        ] {
            assert!(allowed_file_url(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn clips_are_opened() {
        for ok in [
            "https://clips.kick.com/clips/a/clip_1/playlist.m3u8",
            // The clip editor's preview.
            "https://stream.kick.com/x/clip_1_intermediate-playlist.m3u8",
            "https://d1ndex63qxojbr.cloudfront.net/nauth/x/landscape/h264/1080/index.mp4?sig=a&token=b",
            "https://cdn.medal.tv/source/1/a.mp4?auth=exp=1~hmac=b&t=social",
        ] {
            assert!(allowed_file_url(ok).is_some(), "{ok}");
        }
        for bad in [
            "http://clips.kick.com/a/playlist.m3u8",
            "https://clips.kick.com:8443/a/playlist.m3u8",
            "https://user@clips.kick.com/a/playlist.m3u8",
            "https://clips.kick.com/a/clip.exe",
            "https://other.cloudfront.net/nauth/x/index.mp4",
        ] {
            assert!(allowed_file_url(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn twitch_recordings_are_opened() {
        assert!(allowed_file_url("https://usher.ttvnw.net/vod/2955846074.m3u8?sig=a&token=b").is_some());
        for bad in [
            "https://usher.ttvnw.net/vod/../x.m3u8",
            "https://usher.ttvnw.net/api/channel/hls/x.m3u8",
            "http://usher.ttvnw.net/vod/2955846074.m3u8?sig=a&token=b",
        ] {
            assert!(allowed_file_url(bad).is_none(), "{bad}");
        }
    }

    #[test]
    fn an_mp4_has_no_variants_to_ask_for() {
        let url = |s| Url::parse(s).unwrap();
        assert!(!has_variants(&url("https://clips.kick.com/a/clip.mp4?x=1")));
        assert!(has_variants(&url("https://clips.kick.com/a/playlist.m3u8")));
    }

    #[test]
    fn nothing_is_requested_for_an_mp4() {
        // No such host: a request would fail.
        let url = Url::parse("https://clip.invalid/index.mp4").unwrap();
        assert!(tauri::async_runtime::block_on(fetch_variants(&url)).unwrap().is_empty());
    }

    #[test]
    fn auto_takes_the_best_variant_and_a_height_the_closest_below() {
        let v = variants(&[1080, 720, 480]); // tallest first, as parse_master sorts
        assert_eq!(pick_variant(&v, None, None), 0);
        assert_eq!(pick_variant(&v, None, Some(1)), 1); // stepped down
        assert_eq!(pick_variant(&v, Some(720), Some(2)), 1); // a chosen height ignores the cap
        assert_eq!(pick_variant(&v, Some(900), None), 1);
        assert_eq!(pick_variant(&v, Some(100), None), 2);
    }

    #[test]
    fn two_stalls_within_a_minute_step_down_once() {
        let t = Instant::now();
        let mut g = StallGuard::default();
        assert!(!g.stalled(t));
        assert!(g.stalled(t + Duration::from_secs(59)));
        assert!(!g.stalled(t + Duration::from_secs(60))); // counting starts over
        assert!(!StallGuard::default().stalled(t));
    }

    #[test]
    fn quality_switch_keeps_place_and_pause() {
        let state = MpvState { time_pos: Some(812.4), paused: Some(true), ..MpvState::default() };
        assert_eq!(reload_plan(&state, 30.0), (812.4, true));
        assert_eq!(reload_plan(&MpvState { time_pos: None, ..state }, 30.0), (30.0, true));
        assert_eq!(reload_plan(&MpvState::default(), 30.0), (30.0, false));
    }

    #[test]
    fn a_live_stream_undoes_what_a_file_set() {
        let value = |list: &[(&str, String)], name: &str| list.iter().find(|(k, _)| *k == name).map(|(_, v)| v.clone());
        let file = file_properties(812.4, Some("/etc/ssl/ca-bundle.pem"));
        let live = live_properties();
        let expected = [
            ("rebase-start-time", "yes", "no"),
            ("start", "812.4", "none"),
            ("hr-seek", "yes", "default"),
            ("user-agent", crate::kick::USER_AGENT, "libmpv"),
            ("tls-verify", "yes", "yes"),
            ("tls-ca-file", "/etc/ssl/ca-bundle.pem", ""),
            ("demuxer", "lavf", ""),
            ("demuxer-lavf-o", "protocol_whitelist=[https,tls,tcp,crypto]", ""),
        ];
        for (name, of_file, of_live) in expected {
            assert_eq!(value(&file, name).as_deref(), Some(of_file), "{name}");
            assert_eq!(value(&live, name).as_deref(), Some(of_live), "{name}");
        }
        for (name, of_live) in loop_properties(&LoopRange::None) {
            assert_eq!(value(&live, name), Some(of_live), "{name}");
        }
        assert_eq!((file.len(), live.len()), (expected.len(), expected.len() + 3), "a key this test does not know");
        assert_eq!(value(&file_properties(0.0, None), "tls-ca-file"), None);
    }

    fn waiting(on: bool) -> MpvState {
        MpvState { paused_for_cache: Some(on), paused: Some(false), ..MpvState::default() }
    }

    #[test]
    fn a_stall_is_buffering_during_playback() {
        let t = Instant::now();
        let at = |s| t + Duration::from_secs(s);
        let mut watch = FileWatch::new(t);
        // The first buffering after the open.
        assert_eq!(watch.observe(&waiting(true), at(1)), None);
        assert_eq!(watch.observe(&waiting(false), at(2)), None);
        // The first stall; its later states are the same one.
        assert_eq!(watch.observe(&waiting(true), at(20)), None);
        assert_eq!(watch.observe(&waiting(true), at(21)), None);
        assert_eq!(watch.observe(&waiting(false), at(22)), None);
        // The first buffering after a seek.
        watch.expect_buffering(at(30));
        assert_eq!(watch.observe(&waiting(true), at(31)), None);
        assert_eq!(watch.observe(&waiting(false), at(32)), None);
        assert_eq!(watch.observe(&waiting(true), at(40)), Some(FileNews::TooSlow));
        assert_eq!(watch.observe(&waiting(false), at(41)), None);
    }

    #[test]
    fn buffering_after_a_jump_back_to_a_loops_start_is_no_stall() {
        let t = Instant::now();
        let mut watch = FileWatch::new(t);
        watch.observe(&waiting(true), t);
        for second in [30, 60, 90] {
            let at = t + Duration::from_secs(second);
            // mpv jumps by itself: nothing said so.
            let jump = MpvState { seeking: Some(true), ..waiting(false) };
            assert_eq!(watch.observe(&jump, at), None);
            assert_eq!(watch.observe(&waiting(true), at), None, "{second}");
        }
    }

    #[test]
    fn buffering_long_after_the_open_is_a_stall() {
        let t = Instant::now();
        let at = |s| t + Duration::from_secs(s);
        let mut watch = FileWatch::new(t);
        assert_eq!(watch.observe(&waiting(false), at(1)), None);
        assert_eq!(watch.observe(&waiting(true), at(600)), None);
        assert_eq!(watch.observe(&waiting(false), at(601)), None);
        assert_eq!(watch.observe(&waiting(true), at(620)), Some(FileNews::TooSlow));

        // A seek that takes long to arrive is still that seek.
        let mut watch = FileWatch::new(t);
        watch.expect_buffering(at(100));
        assert_eq!(watch.observe(&MpvState { seeking: Some(true), ..waiting(false) }, at(125)), None);
        assert_eq!(watch.observe(&waiting(true), at(126)), None);
        assert_eq!(watch.observe(&waiting(false), at(127)), None);
        assert_eq!(watch.observe(&waiting(true), at(130)), None, "the first stall");
    }

    #[test]
    fn the_end_is_reported_once() {
        let t = Instant::now();
        let mut watch = FileWatch::new(t);
        let end = MpvState { eof_reached: Some(true), ..waiting(false) };
        assert_eq!(watch.observe(&waiting(false), t), None);
        assert_eq!(watch.observe(&end, t), Some(FileNews::Ended));
        assert_eq!(watch.observe(&end, t), None);
        watch.reloaded(t);
        assert_eq!(watch.observe(&end, t), None, "another variant is the same recording");
    }
}

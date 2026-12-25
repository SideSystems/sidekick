//! Line-based HLS playlist model: master variants, media segments, and inlining of the prefetch hints of Kick (IVS) and
//! Twitch.

use std::fmt;
use std::time::Duration;

use reqwest::Url;

#[derive(Debug, Clone, PartialEq)]
pub struct Variant {
    pub uri: Url,
    pub bandwidth: u64,
    pub height: u32,
    pub fps: f64,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Segment {
    pub seq: u64,
    pub uri: Url,
    pub duration: f64,
    pub pdt_ms: Option<i64>,
    pub prefetch: bool,
    pub discontinuity: bool,
    /// The fMP4 init segment (`#EXT-X-MAP`) it needs; `None` for MPEG-TS.
    pub init: Option<Url>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct MediaPlaylist {
    pub target_duration: f64,
    pub segments: Vec<Segment>,
    pub ended: bool,
    /// Twitch has an ad stitched in (see `twitchAds.ts`).
    pub ad: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PlaylistError {
    /// The text does not start with `#EXTM3U`.
    NotAPlaylist,
    /// A master playlist without any video variant.
    NoVariants,
    /// A tag or URI that could not be interpreted (static description, never a URL).
    Malformed(&'static str),
}

impl fmt::Display for PlaylistError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotAPlaylist => write!(f, "not an HLS playlist"),
            Self::NoVariants => write!(f, "master playlist has no video variants"),
            Self::Malformed(what) => write!(f, "malformed playlist: {what}"),
        }
    }
}

impl std::error::Error for PlaylistError {}

/// Splits `KEY=VALUE,KEY="a,b"` into pairs; quoted values may contain commas and are unquoted.
fn parse_attrs(s: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    let mut chars = s.chars().peekable();
    loop {
        while matches!(chars.peek(), Some(',') | Some(' ')) {
            chars.next();
        }
        let mut key = String::new();
        while let Some(&c) = chars.peek() {
            if c == '=' || c == ',' {
                break;
            }
            key.push(c);
            chars.next();
        }
        if key.is_empty() && chars.peek().is_none() {
            break;
        }
        let mut value = String::new();
        if chars.peek() == Some(&'=') {
            chars.next();
            if chars.peek() == Some(&'"') {
                chars.next();
                for c in chars.by_ref() {
                    if c == '"' {
                        break;
                    }
                    value.push(c);
                }
            } else {
                while let Some(&c) = chars.peek() {
                    if c == ',' {
                        break;
                    }
                    value.push(c);
                    chars.next();
                }
            }
        }
        if !key.is_empty() {
            out.push((key.trim().to_string(), value));
        }
    }
    out
}

fn attr<'a>(attrs: &'a [(String, String)], key: &str) -> Option<&'a str> {
    attrs
        .iter()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.as_str())
}

fn check_header(text: &str) -> Result<(), PlaylistError> {
    if text
        .trim_start_matches('\u{feff}')
        .trim_start()
        .starts_with("#EXTM3U")
    {
        Ok(())
    } else {
        Err(PlaylistError::NotAPlaylist)
    }
}

/// Quality label as the app shows it (`labelFor` in hlsEngine.ts): `720p60` above 30 fps, else `480p`.
fn computed_name(height: u32, fps: f64) -> String {
    let rounded = fps.round() as u32;
    if rounded > 30 {
        format!("{height}p{rounded}")
    } else {
        format!("{height}p")
    }
}

/// Video variants of a master playlist, best first. Audio-only and height-less entries are dropped.
///
/// The name is always computed from height and fps like the frontend's `labelFor`; the
/// `#EXT-X-MEDIA` NAME and `VIDEO=` values are ignored (it is the key for quality preferences).
pub fn parse_master(text: &str, base: &Url) -> Result<Vec<Variant>, PlaylistError> {
    check_header(text)?;
    let mut pending: Option<Vec<(String, String)>> = None;
    let mut raw: Vec<(Vec<(String, String)>, Url)> = Vec::new();
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        if let Some(rest) = line.strip_prefix("#EXT-X-STREAM-INF:") {
            pending = Some(parse_attrs(rest));
        } else if !line.starts_with('#') {
            if let Some(a) = pending.take() {
                let uri = base
                    .join(line)
                    .map_err(|_| PlaylistError::Malformed("variant uri"))?;
                raw.push((a, uri));
            }
        }
    }
    let mut variants: Vec<Variant> = raw
        .into_iter()
        .filter_map(|(a, uri)| {
            let height = attr(&a, "RESOLUTION")
                .and_then(|r| r.split(['x', 'X']).nth(1))
                .and_then(|h| h.parse::<u32>().ok())
                .unwrap_or(0);
            if height == 0 {
                return None;
            }
            let fps = attr(&a, "FRAME-RATE")
                .and_then(|f| f.parse::<f64>().ok())
                .unwrap_or(0.0);
            let bandwidth = attr(&a, "BANDWIDTH")
                .and_then(|b| b.parse().ok())
                .unwrap_or(0);
            let name = computed_name(height, fps);
            Some(Variant {
                uri,
                bandwidth,
                height,
                fps,
                name,
            })
        })
        .collect();
    if variants.is_empty() {
        return Err(PlaylistError::NoVariants);
    }
    variants.sort_by(|a, b| b.height.cmp(&a.height).then(b.bandwidth.cmp(&a.bandwidth)));
    Ok(variants)
}

fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (m + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// `2026-10-05T11:51:03.963Z` (or with a `+hh:mm` offset) to epoch milliseconds.
fn parse_iso8601_ms(s: &str) -> Option<i64> {
    let (date, time) = s.trim().split_once(['T', 't'])?;
    let mut d = date.split('-');
    let (y, mo, da) = (
        d.next()?.parse::<i64>().ok()?,
        d.next()?.parse::<i64>().ok()?,
        d.next()?.parse::<i64>().ok()?,
    );
    let split = time.find(['Z', 'z', '+', '-']);
    let (clock, zone) = match split {
        Some(i) => (&time[..i], &time[i..]),
        None => (time, "Z"),
    };
    let mut t = clock.split(':');
    let h = t.next()?.parse::<i64>().ok()?;
    let mi = t.next()?.parse::<i64>().ok()?;
    let sec: f64 = t.next()?.parse().ok()?;
    let offset_min = match zone.chars().next()? {
        'Z' | 'z' => 0,
        sign => {
            let z = zone[1..].replace(':', "");
            if z.len() < 2 {
                return None;
            }
            let hh = z[..2].parse::<i64>().ok()?;
            let mm = z.get(2..4).and_then(|m| m.parse::<i64>().ok()).unwrap_or(0);
            let v = hh * 60 + mm;
            if sign == '-' {
                -v
            } else {
                v
            }
        }
    };
    let days = days_from_civil(y, mo, da);
    Some(
        ((days * 86_400 + h * 3600 + mi * 60 - offset_min * 60) as f64 * 1000.0 + sec * 1000.0)
            .round() as i64,
    )
}

/// The class of the `#EXT-X-DATERANGE` Twitch marks a stitched ad with, while it is in the playlist.
const STITCHED_AD: &str = "twitch-stitched-ad";

/// Media playlist; `#EXT-X-PREFETCH:` and `#EXT-X-TWITCH-PREFETCH:` hints become `prefetch: true` segments (see `prefetch.ts`).
pub fn parse_media(text: &str, base: &Url) -> Result<MediaPlaylist, PlaylistError> {
    check_header(text)?;
    let mut target_duration = 0.0;
    let mut media_seq: u64 = 0;
    let mut ended = false;
    let mut ad = false;
    let mut init: Option<Url> = None;
    let mut segments: Vec<Segment> = Vec::new();
    let mut pdt: Option<i64> = None;
    let mut extinf: Option<f64> = None;
    let mut last_extinf: Option<f64> = None;
    let mut discontinuity = false;
    for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
        let next_seq = |segs: &Vec<Segment>| media_seq + segs.len() as u64;
        // A segment starts where the previous one ended unless it has its own date.
        let continued = |segs: &Vec<Segment>, own: Option<i64>| {
            own.or_else(|| {
                segs.last()
                    .and_then(|p| p.pdt_ms.map(|t| t + (p.duration * 1000.0).round() as i64))
            })
        };
        if let Some(v) = line.strip_prefix("#EXT-X-TARGETDURATION:") {
            target_duration = v
                .trim()
                .parse()
                .map_err(|_| PlaylistError::Malformed("target duration"))?;
        } else if let Some(v) = line.strip_prefix("#EXT-X-MEDIA-SEQUENCE:") {
            media_seq = v
                .trim()
                .parse()
                .map_err(|_| PlaylistError::Malformed("media sequence"))?;
        } else if let Some(v) = line.strip_prefix("#EXT-X-PROGRAM-DATE-TIME:") {
            pdt = Some(parse_iso8601_ms(v).ok_or(PlaylistError::Malformed("program date time"))?);
        } else if let Some(v) = line.strip_prefix("#EXTINF:") {
            let d: f64 = v
                .split(',')
                .next()
                .and_then(|d| d.trim().parse().ok())
                .ok_or(PlaylistError::Malformed("extinf"))?;
            extinf = Some(d);
            last_extinf = Some(d);
        } else if line == "#EXT-X-DISCONTINUITY" {
            discontinuity = true;
        } else if line == "#EXT-X-ENDLIST" {
            ended = true;
        } else if let Some(v) = line.strip_prefix("#EXT-X-MAP:") {
            let attrs = parse_attrs(v);
            // Twitch sends none; half an init segment would play as noise.
            if attr(&attrs, "BYTERANGE").is_some() {
                return Err(PlaylistError::Malformed("map byte range"));
            }
            let uri = attr(&attrs, "URI").and_then(|uri| base.join(uri).ok());
            init = Some(uri.ok_or(PlaylistError::Malformed("map uri"))?);
        } else if let Some(v) = line.strip_prefix("#EXT-X-DATERANGE:") {
            ad |= attr(&parse_attrs(v), "CLASS") == Some(STITCHED_AD);
        } else if let Some(v) =
            line.strip_prefix("#EXT-X-PREFETCH:").or_else(|| line.strip_prefix("#EXT-X-TWITCH-PREFETCH:"))
        {
            // Without a known duration the hint cannot be described; drop it.
            if let Some(duration) = last_extinf {
                let uri = base
                    .join(v.trim())
                    .map_err(|_| PlaylistError::Malformed("prefetch uri"))?;
                let pdt_ms = continued(&segments, None);
                segments.push(Segment {
                    seq: next_seq(&segments),
                    uri,
                    duration,
                    pdt_ms,
                    prefetch: true,
                    discontinuity: std::mem::take(&mut discontinuity),
                    init: init.clone(),
                });
            }
        } else if !line.starts_with('#') {
            if let Some(duration) = extinf.take() {
                let uri = base
                    .join(line)
                    .map_err(|_| PlaylistError::Malformed("segment uri"))?;
                let pdt_ms = continued(&segments, pdt.take());
                segments.push(Segment {
                    seq: next_seq(&segments),
                    uri,
                    duration,
                    pdt_ms,
                    prefetch: false,
                    discontinuity: std::mem::take(&mut discontinuity),
                    init: init.clone(),
                });
            }
        }
    }
    Ok(MediaPlaylist {
        target_duration,
        segments,
        ended,
        ad,
    })
}

/// When to reload a live playlist (hls.js): the last real segment's duration capped by the target
/// duration, halved when the previous reload brought nothing new; never below 500 ms.
pub fn refresh_delay(p: &MediaPlaylist, changed: bool) -> Duration {
    let last = p
        .segments
        .iter()
        .rev()
        .find(|s| !s.prefetch)
        .map(|s| s.duration);
    let mut secs = match last {
        Some(d) if p.target_duration > 0.0 => d.min(p.target_duration),
        Some(d) => d,
        None => p.target_duration,
    };
    if !changed {
        secs /= 2.0;
    }
    Duration::from_secs_f64(secs.max(0.5))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MASTER: &str = include_str!("fixtures/kick_master.m3u8");
    const MEDIA: &str = include_str!("fixtures/kick_media_prefetch.m3u8");
    const RECORDING: &str = include_str!("fixtures/kick_recording.m3u8");

    fn base() -> Url {
        Url::parse("https://example.playback.live-video.net/a/media/hls/master.m3u8").unwrap()
    }

    #[test]
    fn parses_kick_master_variants() {
        let v = parse_master(MASTER, &base()).unwrap();
        assert_eq!(v.len(), 5);
        assert_eq!(v[0].name, "1080p60");
        assert_eq!(v[0].height, 1080);
        assert_eq!(v[0].fps, 60.0);
        assert_eq!(v[0].bandwidth, 6_000_000);
        assert_eq!(
            v[0].uri.as_str(),
            "https://example.playback.live-video.net/a/media/hls/1080p60/playlist.m3u8"
        );
        assert_eq!(v[4].height, 160);
        assert_eq!(v[2].name, "480p");
    }

    #[test]
    fn master_names_fall_back_to_height_and_fps_and_drop_audio_only() {
        let text =
            "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=9,RESOLUTION=1280x720,FRAME-RATE=59.94\na.m3u8\n\
                    #EXT-X-STREAM-INF:BANDWIDTH=5,RESOLUTION=640x360,FRAME-RATE=30\nb.m3u8\n\
                    #EXT-X-STREAM-INF:BANDWIDTH=1,CODECS=\"mp4a.40.2,x\"\nc.m3u8\n";
        let v = parse_master(text, &base()).unwrap();
        assert_eq!(
            v.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(),
            ["720p60", "360p"]
        );
    }

    #[test]
    fn master_names_ignore_media_name_and_video_attributes() {
        let text = "#EXTM3U\n#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID=\"chunked\",NAME=\"1080p60 (Source)\"\n\
                    #EXT-X-STREAM-INF:BANDWIDTH=9,RESOLUTION=1920x1080,FRAME-RATE=60.000,VIDEO=\"chunked\"\na.m3u8\n\
                    #EXT-X-STREAM-INF:BANDWIDTH=5,RESOLUTION=1280x720,FRAME-RATE=30.000,VIDEO=\"720p60\"\nb.m3u8\n";
        let v = parse_master(text, &base()).unwrap();
        assert_eq!(
            v.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(),
            ["1080p60", "720p"]
        );
    }

    #[test]
    fn rejects_non_playlists() {
        assert_eq!(
            parse_media("<html>", &base()),
            Err(PlaylistError::NotAPlaylist)
        );
        assert_eq!(
            parse_master("#EXTM3U\n", &base()),
            Err(PlaylistError::NoVariants)
        );
    }

    #[test]
    fn inlines_prefetch_segments_with_extrapolated_pdt() {
        let p = parse_media(MEDIA, &base()).unwrap();
        assert_eq!(p.target_duration, 6.0);
        assert!(!p.ended);
        assert_eq!(p.segments.len(), 6);
        let seqs: Vec<u64> = p.segments.iter().map(|s| s.seq).collect();
        assert_eq!(seqs, [6837, 6838, 6839, 6840, 6841, 6842]);
        assert!(p.segments[..4].iter().all(|s| !s.prefetch));
        assert!(p.segments[4..].iter().all(|s| s.prefetch));
        let pdt: Vec<i64> = p.segments.iter().map(|s| s.pdt_ms.unwrap()).collect();
        for w in pdt.windows(2) {
            assert_eq!(w[1] - w[0], 2000);
        }
        assert_eq!(pdt[0], FIRST_PDT_MS);
        assert_eq!(p.segments[5].duration, 2.0);
    }

    const FIRST_PDT_MS: i64 = 1_791_201_063_963;

    #[test]
    fn recording_playlist_has_endlist_and_pdt() {
        let p = parse_media(RECORDING, &base()).unwrap();
        assert!(p.ended);
        assert_eq!(p.segments.len(), 3);
        assert_eq!(p.segments[0].pdt_ms, Some(1_791_302_607_660));
        assert_eq!(p.segments[1].pdt_ms, Some(1_791_302_620_160));
        // Undated segment continues from the previous one.
        assert_eq!(p.segments[2].pdt_ms, Some(1_791_302_632_660));
        assert_eq!(
            p.segments[2].uri.as_str(),
            "https://example.playback.live-video.net/a/media/hls/2.ts"
        );
    }

    const TWITCH_TS: &str = include_str!("fixtures/twitch-ts.m3u8");
    const TWITCH_FMP4: &str = include_str!("fixtures/twitch-fmp4.m3u8");
    const TWITCH_AD: &str = include_str!("fixtures/twitch-ad.m3u8");

    #[test]
    fn a_map_is_every_following_segments_init() {
        let p = parse_media(TWITCH_FMP4, &base()).unwrap();
        assert_eq!(p.segments.len(), 6);
        for s in &p.segments {
            assert_eq!(s.init.as_ref().map(Url::as_str), Some("https://example.ttvnw.net/v1/segment/init.mp4"), "{}", s.seq);
        }
        assert!(parse_media(TWITCH_TS, &base()).unwrap().segments.iter().all(|s| s.init.is_none()));
        // Relative to the playlist, and only from where it stands.
        let text = "#EXTM3U\n#EXTINF:2,\na.ts\n#EXT-X-MAP:URI=\"i.mp4\"\n#EXTINF:2,\nb.mp4\n";
        let p = parse_media(text, &base()).unwrap();
        assert_eq!(p.segments[0].init, None);
        assert_eq!(p.segments[1].init, Some(base().join("i.mp4").unwrap()));
    }

    #[test]
    fn a_map_that_would_have_to_be_guessed_is_refused() {
        let with = |attrs: &str| parse_media(&format!("#EXTM3U\n#EXT-X-MAP:{attrs}\n#EXTINF:2,\na.mp4\n"), &base());
        assert_eq!(with("URI=\"i.mp4\",BYTERANGE=\"800@0\""), Err(PlaylistError::Malformed("map byte range")));
        assert_eq!(with("X=1"), Err(PlaylistError::Malformed("map uri")));
    }

    #[test]
    fn twitch_prefetch_hints_are_segments_like_kicks() {
        for text in [TWITCH_TS, TWITCH_FMP4] {
            let p = parse_media(text, &base()).unwrap();
            assert_eq!(p.segments.iter().map(|s| s.prefetch).collect::<Vec<_>>(), [false, false, false, false, true, true]);
            for w in p.segments.windows(2) {
                assert_eq!(w[1].seq, w[0].seq + 1);
                assert_eq!(w[1].pdt_ms.unwrap() - w[0].pdt_ms.unwrap(), 2000);
            }
        }
    }

    #[test]
    fn only_a_stitched_ad_is_an_ad() {
        assert!(parse_media(TWITCH_AD, &base()).unwrap().ad);
        for text in [TWITCH_TS, TWITCH_FMP4, MEDIA] {
            assert!(!parse_media(text, &base()).unwrap().ad);
        }
        let quartile = "#EXTM3U\n#EXT-X-DATERANGE:ID=\"a\",CLASS=\"twitch-ad-quartile\"\n";
        assert!(!parse_media(quartile, &base()).unwrap().ad);
    }

    #[test]
    fn prefetch_without_known_duration_is_dropped_and_discontinuity_flagged() {
        let text = "#EXTM3U\n#EXT-X-PREFETCH:x.ts\n#EXT-X-DISCONTINUITY\n#EXTINF:2.0,\na.ts\n#EXTINF:2.0,\nb.ts\n";
        let p = parse_media(text, &base()).unwrap();
        assert_eq!(p.segments.len(), 2);
        assert!(p.segments[0].discontinuity);
        assert!(!p.segments[1].discontinuity);
        assert_eq!(p.segments[0].pdt_ms, None);
    }

    #[test]
    fn quoted_attribute_values_may_contain_commas() {
        let a = parse_attrs("A=1,CODECS=\"x,y\",B=\"z\"");
        assert_eq!(attr(&a, "CODECS"), Some("x,y"));
        assert_eq!(attr(&a, "B"), Some("z"));
        assert_eq!(attr(&a, "A"), Some("1"));
    }

    #[test]
    fn refresh_delay_uses_segment_duration_not_target_duration() {
        let p = parse_media(MEDIA, &base()).unwrap();
        assert_eq!(refresh_delay(&p, true), Duration::from_secs(2));
        assert_eq!(refresh_delay(&p, false), Duration::from_secs(1));
        let short = MediaPlaylist {
            target_duration: 0.6,
            segments: vec![],
            ended: false,
            ad: false,
        };
        assert_eq!(refresh_delay(&short, false), Duration::from_millis(500));
    }
}

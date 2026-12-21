//! Quality selection for the native loader: fixed preference, audio-only and
//! throughput-driven auto, plus the throughput estimate itself.

use super::playlist::Variant;

/// Encoder waits shorter than this are not discounted (see `fragmentLoader.ts`).
const ENCODER_WAIT_MS: f64 = 40.0;
/// Auto only picks variants whose bandwidth fits this share of the estimate.
const SAFETY_FACTOR: f64 = 0.8;
/// Clean segments required before auto switches up.
const UP_SWITCH_CLEAN_SEGMENTS: u32 = 3;
/// EWMA weight for a half-life of 3 samples: 1 - 0.5^(1/3).
fn alpha() -> f64 {
    1.0 - 0.5f64.powf(1.0 / 3.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Preference {
    Auto,
    Height(u32),
}

/// Moves a load's start forward over an encoder wait, so bytes / (now - start)
/// measures the network. Returns the new start.
pub fn discount_encoder_wait(start_ms: f64, last_chunk_ms: f64, now_ms: f64) -> f64 {
    let gap = now_ms - last_chunk_ms;
    if gap > ENCODER_WAIT_MS {
        start_ms + gap
    } else {
        start_ms
    }
}

/// EWMA of segment download throughput.
#[derive(Debug, Default)]
pub struct Throughput {
    bps: Option<f64>,
}

impl Throughput {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn sample(&mut self, bytes: u64, network_ms: f64) {
        if bytes == 0 || network_ms.is_nan() || network_ms <= 0.0 {
            return;
        }
        let bps = bytes as f64 * 8.0 * 1000.0 / network_ms;
        self.bps = Some(match self.bps {
            None => bps,
            Some(prev) => prev + alpha() * (bps - prev),
        });
    }

    pub fn estimate_bps(&self) -> Option<f64> {
        self.bps
    }
}

/// Index of the highest variant with height <= `height`, else the lowest.
/// `variants` is sorted best first.
fn highest_at_most(variants: &[Variant], height: u32) -> usize {
    variants
        .iter()
        .position(|v| v.height <= height)
        .unwrap_or(variants.len() - 1)
}

/// Index of the lowest variant with height >= `height`, else the lowest.
fn lowest_at_least(variants: &[Variant], height: u32) -> usize {
    variants
        .iter()
        .rposition(|v| v.height >= height)
        .unwrap_or(variants.len() - 1)
}

/// Picks the variant (index into `variants`, best first) for the next segment.
pub fn choose_variant(
    variants: &[Variant],
    pref: Preference,
    audio_only: Option<u32>,
    bps: Option<f64>,
    current: usize,
    clean_segments: u32,
) -> usize {
    if variants.is_empty() {
        return 0;
    }
    if let Some(height) = audio_only {
        return lowest_at_least(variants, height);
    }
    if let Preference::Height(height) = pref {
        return highest_at_most(variants, height);
    }
    let Some(bps) = bps else {
        return current;
    };
    let budget = SAFETY_FACTOR * bps;
    let candidate = variants
        .iter()
        .position(|v| v.bandwidth as f64 <= budget)
        .unwrap_or(variants.len() - 1);
    // Larger index = lower quality: down at once, up only after clean segments.
    let down = candidate > current;
    let up = candidate < current && clean_segments >= UP_SWITCH_CLEAN_SEGMENTS;
    if down || up {
        candidate
    } else {
        current
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reqwest::Url;

    fn ladder() -> Vec<Variant> {
        let uri = Url::parse("https://example.com/v.m3u8").unwrap();
        [
            (1080, 8_500_000, 60.0, "1080p60"),
            (720, 3_500_000, 60.0, "720p60"),
            (480, 1_500_000, 30.0, "480p"),
            (360, 800_000, 30.0, "360p"),
            (160, 250_000, 30.0, "160p"),
        ]
        .into_iter()
        .map(|(height, bandwidth, fps, name)| Variant {
            uri: uri.clone(),
            bandwidth,
            height,
            fps,
            name: name.to_string(),
        })
        .collect()
    }

    fn pick(variants: &[Variant], height: u32) -> usize {
        choose_variant(variants, Preference::Height(height), None, None, 0, 0)
    }

    #[test]
    fn fixed_preference_matches_pick_level() {
        let l = ladder();
        // Same cases as the pickLevel tests; indices are height-descending, like its levels.
        assert_eq!(
            choose_variant(&l, Preference::Height(1080), None, Some(1.0), 3, 0),
            0
        );
        assert_eq!(pick(&l, 1080), 0);
        assert_eq!(pick(&l, 720), 1);
        assert_eq!(pick(&l, 900), 1);
        assert_eq!(pick(&l, 100), 4);
        assert_eq!(pick(&l[1..2], 1080), 0);
    }

    #[test]
    fn audio_only_picks_160p() {
        let l = ladder();
        assert_eq!(
            choose_variant(&l, Preference::Auto, Some(160), Some(1e9), 0, 9),
            4
        );
        // Audio-only wins over a fixed height.
        assert_eq!(
            choose_variant(&l, Preference::Height(1080), Some(160), None, 0, 0),
            4
        );
        // Between renditions: the lowest at or above; above all: the lowest.
        assert_eq!(
            choose_variant(&l, Preference::Auto, Some(200), None, 0, 0),
            3
        );
        assert_eq!(
            choose_variant(&l, Preference::Auto, Some(2000), None, 0, 0),
            4
        );
    }

    #[test]
    fn auto_downswitches_at_once_and_upswitches_after_three_clean_segments() {
        let l = ladder();
        let auto = |bps: Option<f64>, current, clean| {
            choose_variant(&l, Preference::Auto, None, bps, current, clean)
        };
        // 5 Mb/s * 0.8 = 4 Mb/s: 720p fits, 1080p does not.
        assert_eq!(auto(Some(5e6), 0, 0), 1);
        // Plenty of throughput: up only after 3 clean segments.
        assert_eq!(auto(Some(20e6), 1, 2), 1);
        assert_eq!(auto(Some(20e6), 1, 3), 0);
        // Equal stays; no estimate keeps current; nothing fits -> lowest.
        assert_eq!(auto(Some(5e6), 1, 0), 1);
        assert_eq!(auto(None, 2, 9), 2);
        assert_eq!(auto(Some(1e5), 0, 0), 4);
    }

    #[test]
    fn encoder_waits_are_discounted() {
        assert_eq!(discount_encoder_wait(1000.0, 1100.0, 1400.0), 1300.0);
        assert_eq!(discount_encoder_wait(1000.0, 1100.0, 1120.0), 1000.0);
    }

    #[test]
    fn throughput_ewma() {
        let mut t = Throughput::new();
        assert_eq!(t.estimate_bps(), None);
        t.sample(0, 100.0);
        t.sample(1000, 0.0);
        assert_eq!(t.estimate_bps(), None);
        t.sample(1_000_000, 1000.0); // 8 Mb/s
        assert_eq!(t.estimate_bps(), Some(8e6));
        t.sample(500_000, 1000.0); // 4 Mb/s
        let e = t.estimate_bps().unwrap();
        assert!(e < 8e6 && e > 4e6);
        // After 3 more equal samples, half the gap is closed: 4 + 4*0.5.
        let mut t = Throughput::new();
        t.sample(1_000_000, 1000.0);
        for _ in 0..3 {
            t.sample(500_000, 1000.0);
        }
        assert!((t.estimate_bps().unwrap() - 6e6).abs() < 1.0);
    }
}

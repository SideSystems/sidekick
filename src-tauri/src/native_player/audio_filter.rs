//! The sound enhancer for the native player: the page's bass, treble and compressor settings as mpv's `af` chain
//! (ffmpeg's `bass`, `treble`, `acompressor` and `volume` filters). The page only sends numbers; the filter text is
//! built here so a page can never put an arbitrary lavfi graph (e.g. one that reads files) into mpv.

use serde::Deserialize;

/// What the page's `compressorFor` worked out, plus the shelves. dB unless said otherwise.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AudioShape {
    pub bass: f64,
    pub treble: f64,
    /// 0 dB turns the compressor off.
    pub threshold: f64,
    pub ratio: f64,
    /// Gain after the compressor; negative leaves headroom for boosts.
    pub makeup_db: f64,
}

const MAX_SHELF_DB: f64 = 12.0;
/// The low and high shelves' corner frequencies (Hz), as in the page's Web Audio chain.
const BASS_HZ: u32 = 200;
const TREBLE_HZ: u32 = 3500;

/// mpv's `af` value for `shape` (empty: no filtering). Rejects values outside what the page can set.
pub fn af_chain(shape: &AudioShape) -> Result<String, String> {
    let AudioShape { bass, treble, threshold, ratio, makeup_db } = *shape;
    let finite = [bass, treble, threshold, ratio, makeup_db].iter().all(|v| v.is_finite());
    if !finite
        || bass.abs() > MAX_SHELF_DB
        || treble.abs() > MAX_SHELF_DB
        || !(-60.0..=0.0).contains(&threshold)
        || !(1.0..=20.0).contains(&ratio)
        || makeup_db.abs() > 24.0
    {
        return Err("audio settings out of range".into());
    }

    let mut filters = Vec::new();
    if bass != 0.0 {
        filters.push(format!("bass=g={bass:.2}:f={BASS_HZ}"));
    }
    if treble != 0.0 {
        filters.push(format!("treble=g={treble:.2}:f={TREBLE_HZ}"));
    }
    if threshold < 0.0 && ratio > 1.0 {
        // acompressor takes a linear threshold, attack and release in ms, and a knee of 1–8 dB.
        let linear = 10f64.powf(threshold / 20.0);
        filters.push(format!(
            "acompressor=threshold={linear:.6}:ratio={ratio:.3}:knee=8:attack=10:release=250"
        ));
    }
    // acompressor's own makeup cannot go below 1×, so the gain (either way) is a separate volume filter.
    if makeup_db.abs() >= 0.01 {
        filters.push(format!("volume={makeup_db:.2}dB"));
    }
    if filters.is_empty() {
        return Ok(String::new());
    }
    Ok(format!("@sidekick-enhancer:lavfi=[{}]", filters.join(",")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const FLAT: AudioShape = AudioShape { bass: 0.0, treble: 0.0, threshold: 0.0, ratio: 1.0, makeup_db: 0.0 };

    #[test]
    fn flat_settings_remove_the_filter() {
        assert_eq!(af_chain(&FLAT).unwrap(), "");
    }

    #[test]
    fn builds_shelves_compressor_and_gain() {
        let shape = AudioShape { bass: -3.0, treble: 4.0, threshold: -21.6, ratio: 5.4, makeup_db: 2.1 };
        assert_eq!(
            af_chain(&shape).unwrap(),
            "@sidekick-enhancer:lavfi=[bass=g=-3.00:f=200,treble=g=4.00:f=3500,\
             acompressor=threshold=0.083176:ratio=5.400:knee=8:attack=10:release=250,volume=2.10dB]"
        );
    }

    #[test]
    fn only_a_boost_skips_the_compressor() {
        let shape = AudioShape { bass: 8.0, ..FLAT };
        assert_eq!(af_chain(&shape).unwrap(), "@sidekick-enhancer:lavfi=[bass=g=8.00:f=200]");
    }

    #[test]
    fn rejects_values_the_page_cannot_set() {
        for shape in [
            AudioShape { bass: 40.0, ..FLAT },
            AudioShape { treble: f64::NAN, ..FLAT },
            AudioShape { threshold: 5.0, ..FLAT },
            AudioShape { ratio: 0.5, ..FLAT },
            AudioShape { makeup_db: f64::INFINITY, ..FLAT },
        ] {
            assert!(af_chain(&shape).is_err(), "{shape:?}");
        }
    }
}

//! What finite media repeats.

use serde::Deserialize;

/// In JSON `null`, `"all"` or `{ "startS": …, "endS": … }`.
#[derive(Clone, Debug, Default, PartialEq, Deserialize)]
#[serde(from = "Option<Wire>")]
pub enum LoopRange {
    #[default]
    None,
    All,
    /// Seconds.
    Part {
        start_s: f64,
        end_s: f64,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum Whole {
    All,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Wire {
    Whole(Whole),
    #[serde(rename_all = "camelCase")]
    Part {
        start_s: f64,
        end_s: f64,
    },
}

impl From<Option<Wire>> for LoopRange {
    fn from(wire: Option<Wire>) -> Self {
        match wire {
            None => LoopRange::None,
            Some(Wire::Whole(Whole::All)) => LoopRange::All,
            Some(Wire::Part { start_s, end_s }) => LoopRange::Part { start_s, end_s },
        }
    }
}

#[cfg(any(target_os = "linux", test))]
impl LoopRange {
    pub fn check(&self) -> Result<(), String> {
        match self {
            LoopRange::Part { start_s, end_s } if !(start_s.is_finite() && end_s.is_finite() && end_s > start_s) => {
                Err("not a part to repeat".into())
            }
            _ => Ok(()),
        }
    }
}

/// mpv's properties for `range`. They outlive a file.
#[cfg(any(target_os = "linux", test))]
pub fn loop_properties(range: &LoopRange) -> [(&'static str, String); 3] {
    let no = || "no".to_string();
    let (whole, a, b) = match range {
        LoopRange::None => (no(), no(), no()),
        LoopRange::All => ("inf".into(), no(), no()),
        LoopRange::Part { start_s, end_s } => (no(), start_s.to_string(), end_s.to_string()),
    };
    [("loop-file", whole), ("ab-loop-a", a), ("ab-loop-b", b)]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loops_are_mpv_properties_and_none_takes_them_back() {
        let part = loop_properties(&LoopRange::Part { start_s: 12.0, end_s: 42.5 });
        assert_eq!(part, [("loop-file", "no".into()), ("ab-loop-a", "12".into()), ("ab-loop-b", "42.5".into())]);
        assert_eq!(loop_properties(&LoopRange::All)[0], ("loop-file", "inf".into()));
        assert_eq!(
            loop_properties(&LoopRange::None),
            [("loop-file", "no".into()), ("ab-loop-a", "no".into()), ("ab-loop-b", "no".into())]
        );
    }

    #[test]
    fn the_page_names_a_loop() {
        let read = |json: &str| serde_json::from_str::<LoopRange>(json);
        assert_eq!(read("null").unwrap(), LoopRange::None);
        assert_eq!(read(r#""all""#).unwrap(), LoopRange::All);
        assert_eq!(read(r#"{"startS":12,"endS":42.5}"#).unwrap(), LoopRange::Part { start_s: 12.0, end_s: 42.5 });
        assert!(read(r#""some""#).is_err());
    }

    #[test]
    fn a_part_needs_a_length() {
        let part = |start_s, end_s| LoopRange::Part { start_s, end_s }.check();
        assert!(part(1.0, 2.0).is_ok());
        for (start, end) in [(2.0, 2.0), (3.0, 2.0), (f64::NAN, 2.0), (0.0, f64::INFINITY)] {
            assert!(part(start, end).is_err(), "{start} to {end}");
        }
        assert!(LoopRange::All.check().is_ok() && LoopRange::None.check().is_ok());
    }
}

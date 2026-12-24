//! Which edge of a frameless window the pointer is on (`resize.rs` drags it).

/// Which edge or corner of a frameless window the pointer is on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(super) enum ResizeEdge {
    North,
    South,
    East,
    West,
    NorthWest,
    NorthEast,
    SouthWest,
    SouthEast,
}

/// Maps window-local logical coordinates `(x, y)` inside a `width × height` window to the resize edge within `border`
/// logical px of the frame, or `None` inside the client area.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(super) fn resize_edge(width: f64, height: f64, x: f64, y: f64, border: f64) -> Option<ResizeEdge> {
    if !(width > 0.0 && height > 0.0 && border > 0.0) || width <= 2.0 * border || height <= 2.0 * border {
        return None;
    }
    let left = x < border;
    let right = x >= width - border;
    let top = y < border;
    let bottom = y >= height - border;
    match (left, right, top, bottom) {
        (true, false, true, false) => Some(ResizeEdge::NorthWest),
        (false, true, true, false) => Some(ResizeEdge::NorthEast),
        (true, false, false, true) => Some(ResizeEdge::SouthWest),
        (false, true, false, true) => Some(ResizeEdge::SouthEast),
        (true, false, false, false) => Some(ResizeEdge::West),
        (false, true, false, false) => Some(ResizeEdge::East),
        (false, false, true, false) => Some(ResizeEdge::North),
        (false, false, false, true) => Some(ResizeEdge::South),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hit_test_detects_all_edges_and_corners_and_ignores_interior() {
        let (w, h, b) = (1360.0, 820.0, 10.0);
        assert_eq!(resize_edge(w, h, 2.0, 2.0, b), Some(ResizeEdge::NorthWest));
        assert_eq!(resize_edge(w, h, 1358.0, 2.0, b), Some(ResizeEdge::NorthEast));
        assert_eq!(resize_edge(w, h, 2.0, 818.0, b), Some(ResizeEdge::SouthWest));
        assert_eq!(resize_edge(w, h, 1358.0, 818.0, b), Some(ResizeEdge::SouthEast));
        assert_eq!(resize_edge(w, h, 2.0, 400.0, b), Some(ResizeEdge::West));
        assert_eq!(resize_edge(w, h, 1355.0, 400.0, b), Some(ResizeEdge::East));
        assert_eq!(resize_edge(w, h, 600.0, 5.0, b), Some(ResizeEdge::North));
        assert_eq!(resize_edge(w, h, 600.0, 812.0, b), Some(ResizeEdge::South));
        assert_eq!(resize_edge(w, h, 600.0, 400.0, b), None);
        assert_eq!(resize_edge(w, h, 10.0, 10.0, b), None);
        assert_eq!(resize_edge(w, h, 1349.0, 809.0, b), None);
    }

    #[test]
    fn hit_test_ignores_degenerate_windows_or_zero_border() {
        assert_eq!(resize_edge(0.0, 820.0, 1.0, 1.0, 10.0), None);
        assert_eq!(resize_edge(1360.0, 0.0, 1.0, 1.0, 10.0), None);
        assert_eq!(resize_edge(1360.0, 820.0, 1.0, 1.0, 0.0), None);
        assert_eq!(resize_edge(10.0, 10.0, 5.0, 5.0, 10.0), None);
    }
}

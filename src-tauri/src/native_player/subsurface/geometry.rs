//! Where the video subsurface goes and how big its buffer is, and which part of the window the holder leaves
//! transparent for it. Pure: the main thread computes these, the render thread and the holder's draw consume them.

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

use crate::native_player::surface::rect::{area_box, relative_to, AreaBox, CssRect};

/// What the render thread draws: the subsurface's size in logical px, the player's rect relative to it, the scale.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Geometry {
    pub w: i32,
    pub h: i32,
    pub rel: CssRect,
    pub scale: i32,
    pub visible: bool,
}

impl Geometry {
    /// The buffer in device px; a hidden video keeps consuming frames into 1×1.
    pub fn buffer_size(&self) -> (i32, i32) {
        if self.visible {
            (self.w.max(1) * self.scale, self.h.max(1) * self.scale)
        } else {
            (1, 1)
        }
    }
}

/// The visible part of the player (logical px of the WebView) and the geometry for the render thread.
pub fn geometry_for(rect: &CssRect, scale: i32) -> (Option<AreaBox>, Geometry) {
    let scale = scale.max(1);
    let b = area_box(rect, None);
    let g = match b {
        Some(b) => Geometry { w: b.w, h: b.h, rel: relative_to(rect, &b), scale, visible: true },
        None => Geometry { scale, ..Geometry::default() },
    };
    (b, g)
}

/// The subsurface's position relative to the window's surface.
pub fn window_position(webview_offset: (i32, i32), b: &AreaBox) -> (i32, i32) {
    (webview_offset.0 + b.x, webview_offset.1 + b.y)
}

/// The part of the hole the holder may leave transparent: no larger than the buffer the subsurface has presented, so
/// a hole that grew ahead of the next frame shows the background colour, never the desktop.
pub fn holder_clear(hole: Option<AreaBox>, presented_px: (i32, i32), scale: i32) -> Option<AreaBox> {
    let hole = hole?;
    if presented_px.0 <= 1 && presented_px.1 <= 1 {
        return None;
    }
    let scale = scale.max(1);
    let (w, h) = (hole.w.min(presented_px.0 / scale), hole.h.min(presented_px.1 / scale));
    (w > 0 && h > 0).then_some(AreaBox { w, h, ..hole })
}

/// How the holder under the WebView paints.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum HolderPaint {
    /// The GL area backend: black behind the area, as before the subsurface.
    Black,
    /// The subsurface backend: the window's background colour, cleared over each of `clear` where the videos show. They may
    /// overlap: what is cleared is all of them together.
    Opaque { clear: Vec<AreaBox> },
}

pub fn holder_paint(backend_is_subsurface: bool, clear: Vec<AreaBox>) -> HolderPaint {
    if backend_is_subsurface {
        HolderPaint::Opaque { clear }
    } else {
        HolderPaint::Black
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::native_player::surface::rect::{AreaBox, CssClip, CssRect};

    fn rect(x: f64, y: f64, w: f64, h: f64, visible: bool) -> CssRect {
        CssRect { x, y, w, h, radius: 12.0, visible, clip: None, z: 0 }
    }

    #[test]
    fn geometry_for_hidden_rect_is_invisible_1x1() {
        let (b, g) = geometry_for(&rect(0.0, 0.0, 640.0, 360.0, false), 1);
        assert_eq!(b, None);
        assert!(!g.visible);
        assert_eq!(g.buffer_size(), (1, 1));
    }

    #[test]
    fn geometry_for_clipped_rect_keeps_picture_size() {
        let mut r = rect(100.0, 50.0, 640.0, 360.0, true);
        r.clip = Some(CssClip { x: 100.0, y: 80.0, w: 640.0, h: 330.0 });
        let (b, g) = geometry_for(&r, 1);
        assert_eq!(b, Some(AreaBox { x: 100, y: 80, w: 640, h: 330 }));
        assert!(g.visible);
        assert_eq!((g.w, g.h), (640, 330));
        assert_eq!((g.rel.x, g.rel.y, g.rel.w, g.rel.h), (0.0, -30.0, 640.0, 360.0));
        assert_eq!(g.buffer_size(), (640, 330));
    }

    #[test]
    fn geometry_scales_buffer_by_scale_factor() {
        let (_, g) = geometry_for(&rect(0.0, 0.0, 2560.0, 1440.0, true), 2);
        assert_eq!(g.buffer_size(), (5120, 2880));
        let (_, g) = geometry_for(&rect(0.0, 0.0, 2560.0, 1440.0, true), 0);
        assert_eq!((g.scale, g.buffer_size()), (1, (2560, 1440)));
    }

    #[test]
    fn window_position_adds_the_webview_offset() {
        assert_eq!(window_position((0, 32), &AreaBox { x: 1280, y: 0, w: 2560, h: 1440 }), (1280, 32));
    }

    #[test]
    fn holder_clear_never_exceeds_presented() {
        let hole = Some(AreaBox { x: 100, y: 50, w: 800, h: 450 });
        assert_eq!(holder_clear(hole, (640, 360), 1), Some(AreaBox { x: 100, y: 50, w: 640, h: 360 }));
        assert_eq!(holder_clear(hole, (1600, 900), 2), hole);
        assert_eq!(holder_clear(hole, (1, 1), 1), None);
        assert_eq!(holder_clear(None, (640, 360), 1), None);
    }

    #[test]
    fn holder_paints_opaque_on_glarea_backend() {
        let (a, b) = (AreaBox { x: 1, y: 2, w: 30, h: 40 }, AreaBox { x: 20, y: 30, w: 50, h: 60 });
        assert_eq!(holder_paint(false, vec![a, b]), HolderPaint::Black);
        // Overlapping boxes: both are cleared, so the lower video shows around the upper one.
        assert_eq!(holder_paint(true, vec![a, b]), HolderPaint::Opaque { clear: vec![a, b] });
        assert_eq!(holder_paint(true, vec![]), HolderPaint::Opaque { clear: vec![] });
    }
}

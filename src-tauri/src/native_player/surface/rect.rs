//! The page's boxes and the maths on them: where a player's picture lands in the window, and which part of it shows.

use serde::Deserialize;

/// The player's box in CSS px of the window, as the page measures it (`getBoundingClientRect`) plus its corner
/// radius. A hidden rect draws nothing.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct CssRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub radius: f64,
    pub visible: bool,
    /// The part of the box on screen (same space): a scroll container or the window cuts the rest. The picture keeps
    /// the whole box's size and rounding and is only drawn inside this. `None`: all of it shows.
    #[serde(default)]
    pub clip: Option<CssClip>,
    /// Which layer of the page the player is on: 0 the page, 1 the floating player above it.
    #[serde(default)]
    pub z: u8,
}

/// How the picture fills the player's box: the page's `videoFit` setting.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub enum Fit {
    /// All of it, with black bars.
    #[default]
    Fit,
    /// Covers the box, its edges cut off.
    Zoom,
    /// Stretched to the box.
    Fill,
}

/// A clip box in CSS px of the window.
#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct CssClip {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
/// `rect` as a GL viewport `(x, y, w, h)` in device px, y counted from the bottom of a surface `surface_h_px` device
/// px tall, every edge rounded outward. A hidden or empty rect gives a zero area.
pub fn gl_viewport(r: &CssRect, scale: f64, surface_h_px: i32) -> (i32, i32, i32, i32) {
    if !r.visible || !(r.w > 0.0 && r.h > 0.0 && scale > 0.0) {
        return (0, 0, 0, 0);
    }
    let left = (r.x * scale).floor();
    let right = ((r.x + r.w) * scale).ceil();
    let top = (r.y * scale).floor();
    let bottom = ((r.y + r.h) * scale).ceil();
    (
        left as i32,
        surface_h_px - bottom as i32,
        (right - left) as i32,
        (bottom - top) as i32,
    )
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
/// The rect's clip box as a GL scissor box (same space and rounding as [`gl_viewport`]); `None` when it has no clip
/// (nothing to cut). An empty clip gives a zero box: nothing is drawn.
pub fn gl_scissor(r: &CssRect, scale: f64, surface_h_px: i32) -> Option<(i32, i32, i32, i32)> {
    let c = r.clip?;
    let as_rect = CssRect {
        x: c.x,
        y: c.y,
        w: c.w,
        h: c.h,
        visible: r.visible,
        ..CssRect::default()
    };
    Some(gl_viewport(&as_rect, scale, surface_h_px))
}

/// Whether `rect` exposes a non-empty on-screen video hole that requires the `GtkGLArea` and a transparent WebView.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn surface_visible(r: &CssRect) -> bool {
    if !r.visible || !(r.w > 0.0 && r.h > 0.0) {
        return false;
    }
    match r.clip {
        Some(c) => c.w > 0.0 && c.h > 0.0,
        None => true,
    }
}

/// Where the GLArea sits: the visible part of the player, in logical px of the window. GTK3 composites the transparent
/// WebView over the area on the CPU, so every video frame costs the area's size; a window-sized area made a big window
/// pay for all of its pixels 60 times a second.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct AreaBox {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// The video's width / height from mpv's `width` and `height`; `None` while there is no picture.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn picture_aspect(width: Option<i64>, height: Option<i64>) -> Option<f64> {
    match (width, height) {
        (Some(w), Some(h)) if w > 0 && h > 0 => Some(w as f64 / h as f64),
        _ => None,
    }
}

/// The aspect to narrow a player's box to, for `area_box`: only `Fit` leaves bars.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn aspect_for(fit: Fit, aspect: Option<f64>) -> Option<f64> {
    aspect.filter(|_| fit == Fit::Fit)
}

/// The part of `r` on screen that shows the picture: `r` narrowed to the centred `aspect` box mpv draws the picture in
/// (its bars are black, painted under the area), then cut by its clip; edges rounded outward. `None` when nothing shows.
/// An unknown `aspect` keeps the whole box.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn area_box(r: &CssRect, aspect: Option<f64>) -> Option<AreaBox> {
    if !surface_visible(r) {
        return None;
    }
    let (mut left, mut top, mut right, mut bottom) = (r.x, r.y, r.x + r.w, r.y + r.h);
    if let Some(a) = aspect.filter(|a| a.is_finite() && *a > 0.0) {
        if r.w / r.h > a {
            let w = r.h * a;
            left = r.x + (r.w - w) / 2.0;
            right = left + w;
        } else {
            let h = r.w / a;
            top = r.y + (r.h - h) / 2.0;
            bottom = top + h;
        }
    }
    if let Some(c) = r.clip {
        left = left.max(c.x);
        top = top.max(c.y);
        right = right.min(c.x + c.w);
        bottom = bottom.min(c.y + c.h);
    }
    if right <= left || bottom <= top {
        return None;
    }
    let (x, y) = (left.floor() as i32, top.floor() as i32);
    Some(AreaBox { x, y, w: right.ceil() as i32 - x, h: bottom.ceil() as i32 - y })
}

/// `r` and its clip in the area's own coordinates (moved by `-b.x`, `-b.y`); size, rounding and visibility unchanged.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn relative_to(r: &CssRect, b: &AreaBox) -> CssRect {
    let (dx, dy) = (f64::from(b.x), f64::from(b.y));
    CssRect {
        x: r.x - dx,
        y: r.y - dy,
        clip: r.clip.map(|c| CssClip { x: c.x - dx, y: c.y - dy, ..c }),
        ..*r
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, w: f64, h: f64, visible: bool) -> CssRect {
        CssRect {
            x,
            y,
            w,
            h,
            radius: 12.0,
            visible,
            clip: None,
            z: 0,
        }
    }

    #[test]
    fn maps_css_rect_to_gl_viewport_with_scale_and_flip() {
        // A 1051 CSS px tall surface at scale 2 is 2102 device px tall; the rect's bottom edge is at 50 + 360 = 410.
        let r = rect(100.0, 50.0, 640.0, 360.0, true);
        assert_eq!(
            gl_viewport(&r, 2.0, 2 * 1051),
            (200, 2 * 1051 - 2 * 410, 1280, 720)
        );
        // Fractional edges round outward: left/top down, right/bottom up.
        let r = rect(10.3, 20.6, 100.2, 50.1, true);
        // left 10, right ceil(110.5) = 111, top 20, bottom ceil(70.7) = 71.
        assert_eq!(gl_viewport(&r, 1.0, 1000), (10, 1000 - 71, 101, 51));
    }

    #[test]
    fn maps_css_clip_to_gl_scissor_with_scale_and_flip() {
        // Scrolled 30 CSS px under a column whose top is at y 80: the picture keeps its box (50..410), the scissor is
        // the part from 80 down; at scale 2 on a 2102 device px surface.
        let mut r = rect(100.0, 50.0, 640.0, 360.0, true);
        r.clip = Some(CssClip {
            x: 100.0,
            y: 80.0,
            w: 640.0,
            h: 330.0,
        });
        assert_eq!(gl_viewport(&r, 2.0, 2102), (200, 2102 - 820, 1280, 720));
        assert_eq!(
            gl_scissor(&r, 2.0, 2102),
            Some((200, 2102 - 820, 1280, 660))
        );
        // Fractional edges round outward, as the viewport's.
        r.clip = Some(CssClip {
            x: 10.3,
            y: 20.6,
            w: 100.2,
            h: 50.1,
        });
        assert_eq!(gl_scissor(&r, 1.0, 1000), Some((10, 1000 - 71, 101, 51)));
        // No clip: no scissor. An empty clip: a zero box, nothing drawn.
        r.clip = None;
        assert_eq!(gl_scissor(&r, 2.0, 2102), None);
        r.clip = Some(CssClip::default());
        assert_eq!(gl_scissor(&r, 2.0, 2102), Some((0, 0, 0, 0)));
    }

    #[test]
    fn hidden_rect_maps_to_zero_area() {
        assert_eq!(
            gl_viewport(&rect(100.0, 50.0, 640.0, 360.0, false), 2.0, 2102),
            (0, 0, 0, 0)
        );
        assert_eq!(
            gl_viewport(&rect(100.0, 50.0, 0.0, 360.0, true), 2.0, 2102),
            (0, 0, 0, 0)
        );
        assert_eq!(
            gl_viewport(&rect(100.0, 50.0, 640.0, -1.0, true), 2.0, 2102),
            (0, 0, 0, 0)
        );
    }

    #[test]
    fn area_box_follows_clip_and_rounds_outward() {
        let mut r = rect(10.4, 20.6, 100.2, 50.0, true);
        r.clip = Some(CssClip { x: 10.4, y: 30.0, w: 100.2, h: 40.6 });
        assert_eq!(area_box(&r, None), Some(AreaBox { x: 10, y: 30, w: 101, h: 41 }));
        r.clip = None;
        assert_eq!(area_box(&r, None), Some(AreaBox { x: 10, y: 20, w: 101, h: 51 }));
    }

    #[test]
    fn area_box_shrinks_to_the_picture_on_a_wider_box() {
        // 16:9 in a 32:9 fullscreen box: only the middle half shows the picture; the bars are not part of the area.
        let r = rect(0.0, 0.0, 5120.0, 1440.0, true);
        assert_eq!(area_box(&r, Some(16.0 / 9.0)), Some(AreaBox { x: 1280, y: 0, w: 2560, h: 1440 }));
    }

    #[test]
    fn area_box_shrinks_to_the_picture_on_a_taller_box() {
        // 1000 × 562.5 centred: top 218.75, bottom 781.25, rounded outward.
        let r = rect(0.0, 0.0, 1000.0, 1000.0, true);
        assert_eq!(area_box(&r, Some(16.0 / 9.0)), Some(AreaBox { x: 0, y: 218, w: 1000, h: 564 }));
    }

    #[test]
    fn area_box_cuts_the_picture_by_the_clip() {
        let mut r = rect(0.0, 0.0, 5120.0, 1440.0, true);
        r.clip = Some(CssClip { x: 0.0, y: 100.0, w: 5120.0, h: 1340.0 });
        assert_eq!(area_box(&r, Some(16.0 / 9.0)), Some(AreaBox { x: 1280, y: 100, w: 2560, h: 1340 }));
    }

    #[test]
    fn area_box_ignores_an_unknown_or_bad_aspect() {
        let r = rect(10.0, 20.0, 640.0, 360.0, true);
        let whole = Some(AreaBox { x: 10, y: 20, w: 640, h: 360 });
        assert_eq!(area_box(&r, None), whole);
        assert_eq!(area_box(&r, Some(0.0)), whole);
        assert_eq!(area_box(&r, Some(f64::NAN)), whole);
        assert_eq!(area_box(&r, Some(f64::INFINITY)), whole);
    }

    #[test]
    fn picture_aspect_comes_from_mpv_video_size() {
        assert_eq!(picture_aspect(Some(1920), Some(1080)), Some(1920.0 / 1080.0));
        assert_eq!(picture_aspect(None, Some(1080)), None);
        assert_eq!(picture_aspect(Some(1920), Some(0)), None);
    }

    #[test]
    fn area_box_is_none_for_hidden_or_empty_rect() {
        assert_eq!(area_box(&rect(0.0, 0.0, 640.0, 360.0, false), None), None);
        assert_eq!(area_box(&rect(0.0, 0.0, 0.0, 360.0, true), None), None);
        let mut r = rect(0.0, 0.0, 640.0, 360.0, true);
        r.clip = Some(CssClip { x: 0.0, y: 0.0, w: 640.0, h: 0.0 });
        assert_eq!(area_box(&r, None), None);
    }

    #[test]
    fn relative_rect_keeps_picture_size_when_clipped() {
        let mut r = rect(100.0, 50.0, 640.0, 360.0, true);
        r.clip = Some(CssClip { x: 100.0, y: 80.0, w: 640.0, h: 330.0 });
        let b = area_box(&r, None).unwrap();
        assert_eq!(b, AreaBox { x: 100, y: 80, w: 640, h: 330 });
        let rel = relative_to(&r, &b);
        assert_eq!((rel.x, rel.y, rel.w, rel.h, rel.radius, rel.visible), (0.0, -30.0, 640.0, 360.0, 12.0, true));
        let c = rel.clip.unwrap();
        assert_eq!((c.x, c.y, c.w, c.h), (0.0, 0.0, 640.0, 330.0));
        // The picture's bottom edge is the area's bottom; its top 30 px lie above the area and are not drawn.
        assert_eq!(gl_viewport(&rel, 1.0, 330), (0, 0, 640, 360));
        assert_eq!(gl_scissor(&rel, 1.0, 330), Some((0, 0, 640, 330)));
    }

    #[test]
    fn zoom_and_fill_use_the_whole_box() {
        assert_eq!(aspect_for(Fit::Fit, Some(1.5)), Some(1.5));
        assert_eq!(aspect_for(Fit::Zoom, Some(1.5)), None);
        assert_eq!(aspect_for(Fit::Fill, Some(1.5)), None);
    }

    #[test]
    fn fit_and_z_come_from_the_page() {
        let fit = |word: &str| serde_json::from_value::<Fit>(word.into()).ok();
        assert_eq!([fit("fit"), fit("zoom"), fit("fill"), fit("Fit")], [Some(Fit::Fit), Some(Fit::Zoom), Some(Fit::Fill), None]);
        let mut json = serde_json::json!({ "x": 0, "y": 0, "w": 1, "h": 1, "radius": 0, "visible": true });
        assert_eq!(serde_json::from_value::<CssRect>(json.clone()).unwrap().z, 0);
        json["z"] = 1.into();
        assert_eq!(serde_json::from_value::<CssRect>(json).unwrap().z, 1);
    }

    #[test]
    fn surface_visibility_requires_visible_non_empty_rect_and_clip() {
        assert!(surface_visible(&rect(100.0, 50.0, 640.0, 360.0, true)));
        assert!(!surface_visible(&rect(100.0, 50.0, 640.0, 360.0, false)));
        assert!(!surface_visible(&rect(100.0, 50.0, 0.0, 360.0, true)));
        assert!(!surface_visible(&rect(100.0, 50.0, 640.0, 0.0, true)));

        let mut clipped = rect(100.0, 50.0, 640.0, 360.0, true);
        clipped.clip = Some(CssClip { x: 100.0, y: 80.0, w: 640.0, h: 300.0 });
        assert!(surface_visible(&clipped));

        clipped.clip = Some(CssClip { x: 100.0, y: 80.0, w: 0.0, h: 300.0 });
        assert!(!surface_visible(&clipped));
    }

    #[test]
    fn css_rect_deserializes_from_the_page() {
        let rect: CssRect = serde_json::from_value(serde_json::json!({
            "x": 1.5, "y": 2.0, "w": 640.0, "h": 360.0, "radius": 12.0, "visible": true
        }))
        .unwrap();
        assert_eq!(
            rect,
            CssRect {
                x: 1.5,
                y: 2.0,
                w: 640.0,
                h: 360.0,
                radius: 12.0,
                visible: true,
                clip: None,
                z: 0,
            }
        );
        let clipped: CssRect = serde_json::from_value(serde_json::json!({
            "x": 1.5, "y": 2.0, "w": 640.0, "h": 360.0, "radius": 12.0, "visible": true,
            "clip": { "x": 1.5, "y": 80.0, "w": 640.0, "h": 282.0 }
        }))
        .unwrap();
        assert_eq!(
            clipped.clip,
            Some(CssClip {
                x: 1.5,
                y: 80.0,
                w: 640.0,
                h: 282.0
            })
        );
    }
}

//! Where the videos are drawn: for each player a `GtkGLArea` under the (transparent) WebView, and the rectangle the page
//! gives it.
//!
//! The window's WebView moves into a `GtkOverlay` whose lowest overlay children are the GLAreas (the main child is an empty
//! box that sizes the overlay), stacked as the page wants its players (`stacking`). An area is only as large as the visible part of the player (`area_box`) and is placed there by
//! its margins; overlay children never change the window's size, so an old placement cannot stop the window shrinking: GTK3 composites the transparent WebView over it
//! on the CPU, so per frame it costs the video's pixels, not the window's. mpv renders each frame into an offscreen
//! framebuffer the size of the player's rect; the GLArea is cleared to transparent and the frame drawn into it as a quad
//! with rounded corners (see `gl.rs`), placed in the area's own coordinates (`relative_to`). The page shows it by being
//! transparent there.
//!
//! Each player has a view (`View`): its box and, while it is open, a screen (`Screen`): the mpv core and what draws it. A
//! screen outlives its player: one is kept as the spare for the next, as `Players` keeps its core.
//!
//! Threading: every GTK and GL call, and the render context's create, render and free, happen on the GTK main thread;
//! that state lives in a thread-local. The mpv cores (`Arc<MpvSession>`) are shared with the command handlers, through
//! `Players`. mpv's update callback only schedules a redraw on the main loop.

use std::collections::{BTreeMap, BTreeSet};

use serde::Deserialize;

#[cfg(target_os = "linux")]
pub use imp::{
    create_render_context_with, draw, ensure_core, fit, forget, forget_all, install, on_main, on_main_later, release,
    render_ready, retire, set_fit, set_picture_aspect, set_rect,
};

use super::players::{PlayerId, SPARE};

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

/// The order to stack `views` (`CssRect::z`, in the order they opened) in, bottom first.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn stacking(views: &[(PlayerId, u8)]) -> Vec<PlayerId> {
    let mut views = views.to_vec();
    views.sort_by_key(|&(_, z)| z);
    views.into_iter().map(|(player, _)| player).collect()
}

/// One player's place on the page. The page sends its rect and fit before it opens it.
#[derive(Debug)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
struct View<S> {
    rect: CssRect,
    /// The playing video's width / height, `None` while unknown.
    aspect: Option<f64>,
    fit: Fit,
    /// Counts up with every open.
    opened: u64,
    /// `None` until the player opens: black waits there for the picture.
    screen: Option<S>,
}

/// The players' views, and the screen (`S`) kept for the next one.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
struct Views<S> {
    views: BTreeMap<PlayerId, View<S>>,
    spare: Option<S>,
    /// Players that closed: what still arrives for them must not bring their view back.
    closed: BTreeSet<PlayerId>,
    opens: u64,
}

impl<S> Default for View<S> {
    fn default() -> Self {
        View { rect: CssRect::default(), aspect: None, fit: Fit::default(), opened: 0, screen: None }
    }
}

impl<S> Default for Views<S> {
    fn default() -> Self {
        Views { views: BTreeMap::new(), spare: None, closed: BTreeSet::new(), opens: 0 }
    }
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl<S> Views<S> {
    /// The view of `player`, made if it has none yet; `None` when it has closed.
    fn entry(&mut self, player: PlayerId) -> Option<&mut View<S>> {
        if player == SPARE || self.closed.contains(&player) {
            return None;
        }
        Some(self.views.entry(player).or_default())
    }

    /// `player` opens: it gets the spare screen.
    fn open(&mut self, player: PlayerId) {
        self.closed.remove(&player);
        self.opens += 1;
        let view = self.views.entry(player).or_default();
        view.opened = self.opens;
        view.screen = self.spare.take();
    }

    /// Takes `player`'s screen away: it becomes the spare (`keep`), or is handed back. Either way `Some` is a screen too many,
    /// for the caller to free. The view waits, until `forget`.
    fn close(&mut self, player: PlayerId, keep: bool) -> Option<S> {
        let screen = self.views.get_mut(&player)?.screen.take()?;
        if keep {
            self.spare.replace(screen)
        } else {
            Some(screen)
        }
    }

    /// `player` is gone for good.
    fn forget(&mut self, player: PlayerId) {
        self.views.remove(&player);
        self.closed.insert(player);
    }

    /// Every player is gone, and IDs start over.
    fn forget_all(&mut self) {
        self.views.clear();
        self.closed.clear();
    }

    /// The open players, bottom first.
    fn stacking(&self) -> Vec<PlayerId> {
        let mut open: Vec<_> = self.views.iter().filter(|(_, view)| view.screen.is_some()).collect();
        open.sort_by_key(|(_, view)| view.opened);
        stacking(&open.iter().map(|(&player, view)| (player, view.rect.z)).collect::<Vec<_>>())
    }

    fn any_visible(&self) -> bool {
        self.views.values().any(|view| surface_visible(&view.rect))
    }

    /// The screen `is` picks, a player's or the spare, and its player's rect (hidden for the spare).
    fn find(&mut self, is: impl Fn(&S) -> bool) -> Option<(CssRect, &mut S)> {
        let playing = self.views.values_mut().filter_map(|view| Some((view.rect, view.screen.as_mut()?)));
        let spare = self.spare.as_mut().map(|screen| (CssRect::default(), screen));
        playing.chain(spare).find(|(_, screen)| is(screen))
    }

    /// Takes every screen, the spare too.
    fn take_screens(&mut self) -> Vec<S> {
        let playing = self.views.values_mut().filter_map(|view| view.screen.take());
        playing.chain(self.spare.take()).collect()
    }
}

/// Which edge or corner of a frameless window the pointer is on.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
enum ResizeEdge {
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
fn resize_edge(width: f64, height: f64, x: f64, y: f64, border: f64) -> Option<ResizeEdge> {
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

#[cfg(target_os = "linux")]
mod imp {
    use std::cell::{Cell, RefCell};
    use std::ffi::{c_int, c_void, CStr};
    use std::rc::Rc;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::{Arc, OnceLock};
    use std::thread::ThreadId;

    use gtk::prelude::*;
    use tauri::{Manager, Runtime, WebviewWindow};

    use super::{
        area_box, aspect_for, gl_scissor, gl_viewport, relative_to, resize_edge, surface_visible, AreaBox, CssRect, Fit,
        ResizeEdge, View, Views,
    };
    use crate::native_player::ffi::{
        self, mpv_opengl_fbo, mpv_opengl_init_params, mpv_render_param, Libmpv,
    };
    use crate::native_player::backend::{backend, fall_back, Backend};
    use crate::native_player::gl::{self, Gl};
    use crate::native_player::mpv::MpvSession;
    use crate::native_player::players::{PlayerId, SPARE};
    use crate::native_player::subsurface::{self, geometry};
    use crate::native_player::{player, protocol};

    /// Matches `backgroundColor: "#0b0b0c"` in `tauri.conf.json`. Keeping the WebView opaque whenever no native video
    /// hole is open avoids GTK3 alpha-compositing and `gdk_cairo_draw_from_gl` readbacks on every scroll frame.
    fn opaque_bg() -> gtk::gdk::RGBA {
        gtk::gdk::RGBA::new(11.0 / 255.0, 11.0 / 255.0, 12.0 / 255.0, 1.0)
    }

    fn transparent_bg() -> gtk::gdk::RGBA {
        gtk::gdk::RGBA::new(0.0, 0.0, 0.0, 0.0)
    }

    /// The main thread's half, the window's part: the overlay and its holder, the WebView whose transparency toggles with the
    /// holes, and the players' views.
    struct Surface {
        overlay: gtk::Overlay,
        /// The overlay's main child under the WebView: black on the GL area backend; on the subsurface backend the
        /// window's background colour with the holes cleared where the subsurfaces show.
        holder: gtk::Box,
        webview: Option<webkit2gtk::WebView>,
        views: Views<Screen>,
        /// `views.stacking()`, as last applied.
        stacked: Vec<PlayerId>,
        /// A view is visible, so the WebView is transparent.
        active: bool,
    }

    /// An mpv core and what draws it. On the subsurface backend that is the player's subsurface and render thread (see
    /// `subsurface`), and only `core` is set.
    #[derive(Default)]
    struct Screen {
        area: Option<gtk::GLArea>,
        /// Where the area is now, `None` until a rect first shows.
        placed: Option<AreaBox>,
        gl: Option<Gl>,
        render: Option<*mut ffi::mpv_render_context>,
        /// mpv's update callback has a pointer to it while `render` exists.
        redraw: Option<Arc<Redraw>>,
        /// `None` when it could not be made.
        core: Option<Arc<MpvSession>>,
    }

    /// What mpv's update callback redraws.
    struct Redraw {
        area: glib::SendWeakRef<gtk::GLArea>,
        /// A redraw is scheduled and not yet run, so mpv's per-frame updates don't pile up idle sources.
        pending: AtomicBool,
    }

    impl Screen {
        /// Shows the area while its player's box does. An area stays visible until `on_realize` has created its GL and mpv
        /// render context, so `native_player_available()` reports true even before the first stream opens.
        fn show(&self, visible: bool) {
            let Some(area) = self.area.as_ref() else { return };
            if visible && !area.is_visible() {
                area.show();
            } else if !visible && area.is_visible() && area.is_realized() {
                area.hide();
            }
        }
    }

    /// Draws of the WebView widget and renders of the video area since the last perf log line (`SIDEKICK_PERF_LOG`).
    static WEBVIEW_DRAWS: AtomicU64 = AtomicU64::new(0);
    static AREA_RENDERS: AtomicU64 = AtomicU64::new(0);

    fn start_draw_log(webview: &webkit2gtk::WebView) {
        use gtk::prelude::WidgetExt;
        webview.connect_draw(|_, _| {
            WEBVIEW_DRAWS.fetch_add(1, Ordering::Relaxed);
            glib::Propagation::Proceed
        });
        let wv = webview.clone();
        glib::timeout_add_seconds_local(5, move || {
            let draws = WEBVIEW_DRAWS.swap(0, Ordering::Relaxed);
            let renders = AREA_RENDERS.swap(0, Ordering::Relaxed);
            let areas = with_surface(|s| {
                s.views.views.values().filter_map(|view| view.screen.as_ref()?.placed).collect::<Vec<_>>()
            })
            .unwrap_or_default();
            log::info!(
                "perf: webview draws {:.1}/s at {}x{}, video renders {:.1}/s in {:?}",
                draws as f64 / 5.0,
                wv.allocated_width(),
                wv.allocated_height(),
                renders as f64 / 5.0,
                areas
            );
            glib::ControlFlow::Continue
        });
    }

    /// `player`'s video has another aspect (a stream opened or switched): fits its area to the picture again. Main thread
    /// only.
    pub fn set_picture_aspect(player: PlayerId, aspect: Option<f64>) {
        with_surface(|s| {
            let Some(view) = s.views.views.get_mut(&player) else { return };
            view.aspect = aspect;
            place_area(view);
            queue_area_render(view);
        });
    }

    /// Moves and sizes the view's area to the visible part of the rect, when that changed. A hidden rect leaves it where it
    /// was.
    fn place_area(view: &mut View<Screen>) {
        let Some(screen) = view.screen.as_mut() else { return };
        let Some(area) = screen.area.as_ref() else { return };
        let Some(b) = area_box(&view.rect, aspect_for(view.fit, view.aspect)) else { return };
        if screen.placed == Some(b) {
            return;
        }
        area.set_margin_start(b.x.max(0));
        area.set_margin_top(b.y.max(0));
        area.set_size_request(b.w.max(1), b.h.max(1));
        screen.placed = Some(b);
    }

    fn queue_area_render(view: &View<Screen>) {
        let area = view.screen.as_ref().and_then(|screen| screen.area.as_ref());
        if let Some(area) = area.filter(|a| surface_visible(&view.rect) && a.is_visible()) {
            area.queue_render();
        }
    }

    /// Subsurface backend: the player's video goes to the visible part of its rect and the holder's hole follows it. The
    /// holder's redraw also makes GTK commit the window, which applies the subsurface's new position.
    fn place_subsurface(s: &Surface, player: PlayerId) {
        s.holder.queue_draw();
        let Some(view) = s.views.views.get(&player) else { return };
        let offset = s
            .webview
            .as_ref()
            .and_then(|wv| wv.toplevel().and_then(|top| wv.translate_coordinates(&top, 0, 0)))
            .unwrap_or((0, 0));
        let (b, g) = geometry::geometry_for(&view.rect, s.holder.scale_factor());
        subsurface::place(player, b, offset, g);
    }

    /// Subsurface backend: the window has another scale factor or surface, so everything is sent again.
    fn place_all_subsurfaces() {
        SURFACE.with(|s| {
            let Ok(mut s) = s.try_borrow_mut() else { return };
            if let Some(s) = s.as_mut().filter(|_| subsurface::active()) {
                for player in s.views.stacking() {
                    place_subsurface(s, player);
                }
                s.stacked.clear();
                restack(s);
            }
        });
    }

    /// Puts the videos in the order the page wants them, when that changed.
    fn restack(s: &mut Surface) {
        let order = s.views.stacking();
        if order == s.stacked {
            return;
        }
        if subsurface::active() {
            subsurface::restack(&order);
            s.holder.queue_draw();
        } else {
            let areas = order.iter().filter_map(|player| s.views.views[player].screen.as_ref()?.area.as_ref());
            // The areas are the lowest children, so none of these comes above the WebView.
            for (index, area) in (0..).zip(areas) {
                s.overlay.reorder_overlay(area, index);
            }
        }
        s.stacked = order;
    }

    /// Redraws the holder (a subsurface presented a buffer of another size). Main thread.
    fn queue_holder_draw() {
        SURFACE.with(|s| {
            if let Ok(s) = s.try_borrow() {
                if let Some(s) = s.as_ref() {
                    s.holder.queue_draw();
                }
            }
        });
    }

    /// Paints the holder: see `geometry::holder_paint`.
    fn draw_holder(holder: &gtk::Box, cr: &gtk::cairo::Context) {
        let scale = holder.scale_factor();
        let (mut clear, mut waiting) = (Vec::new(), Vec::new());
        SURFACE.with(|s| {
            let Ok(s) = s.try_borrow() else { return };
            for (&player, view) in s.iter().flat_map(|s| &s.views.views) {
                let hole = geometry::geometry_for(&view.rect, scale).0;
                if view.screen.is_some() {
                    clear.extend(geometry::holder_clear(hole, subsurface::presented(player), scale));
                } else {
                    waiting.extend(hole);
                }
            }
        });
        let fill = |boxes: &[AreaBox]| {
            for b in boxes {
                cr.rectangle(f64::from(b.x), f64::from(b.y), f64::from(b.w), f64::from(b.h));
                let _ = cr.fill();
            }
        };
        match geometry::holder_paint(subsurface::active(), clear) {
            geometry::HolderPaint::Black => {
                cr.set_source_rgb(0.0, 0.0, 0.0);
                let _ = cr.paint();
            }
            geometry::HolderPaint::Opaque { clear } => {
                let bg = opaque_bg();
                cr.set_source_rgb(bg.red(), bg.green(), bg.blue());
                let _ = cr.paint();
                // Black waits for a player that is not open yet, as an open one without a picture is.
                cr.set_source_rgb(0.0, 0.0, 0.0);
                fill(&waiting);
                cr.set_operator(gtk::cairo::Operator::Clear);
                fill(&clear);
                cr.set_operator(gtk::cairo::Operator::Over);
            }
        }
    }

    /// Shows the areas of the visible views, and makes the WebView transparent while there is one.
    fn apply_visibility(s: &mut Surface) {
        use webkit2gtk::WebViewExt;
        for view in s.views.views.values() {
            if let Some(screen) = &view.screen {
                screen.show(surface_visible(&view.rect));
            }
        }
        if let Some(spare) = &s.views.spare {
            spare.show(false);
        }
        let active = s.views.any_visible();
        if active != s.active {
            if let Some(wv) = s.webview.as_ref() {
                wv.set_background_color(&if active { transparent_bg() } else { opaque_bg() });
            }
            s.active = active;
        }
    }

    thread_local! {
        static SURFACE: RefCell<Option<Surface>> = const { RefCell::new(None) };
    }

    /// A render context exists.
    static READY: AtomicBool = AtomicBool::new(false);
    static MAIN_THREAD: OnceLock<ThreadId> = OnceLock::new();

    /// `f` on the surface; `None` when there is none. It must not realize or remove a widget: the handlers borrow the
    /// surface too.
    fn with_surface<T>(f: impl FnOnce(&mut Surface) -> T) -> Option<T> {
        SURFACE.with(|s| s.borrow_mut().as_mut().map(f))
    }

    /// Whether mpv can draw here: the render context was created.
    pub fn render_ready() -> bool {
        READY.load(Ordering::SeqCst)
    }

    /// Runs `f` on the GTK main thread and waits for it (inline when already there).
    pub fn on_main<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
        let main = *MAIN_THREAD
            .get()
            .ok_or("the video surface is not installed")?;
        if main == std::thread::current().id() {
            return Ok(f());
        }
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        glib::MainContext::default().invoke(move || {
            let _ = tx.send(f());
        });
        rx.recv().map_err(|_| "the main loop is gone".to_string())
    }

    /// Runs `f` on the GTK main thread without waiting for it: for mpv's event thread, which the main thread may be
    /// waiting for.
    pub fn on_main_later(f: impl FnOnce() + Send + 'static) {
        glib::MainContext::default().invoke(f);
    }

    /// The page's box for `player`. Nothing happens when it has closed. Main thread only (see [`on_main`]).
    pub fn set_rect(player: PlayerId, rect: CssRect) {
        change_view(player, |view| view.rect = rect);
    }

    /// How `player`'s picture fills its box; mpv has to be told too. Main thread only.
    pub fn set_fit(player: PlayerId, fit: Fit) {
        change_view(player, |view| view.fit = fit);
    }

    /// The fit last set for `player`. Main thread only.
    pub fn fit(player: PlayerId) -> Fit {
        with_surface(|s| s.views.views.get(&player).map(|view| view.fit)).flatten().unwrap_or_default()
    }

    fn change_view(player: PlayerId, change: impl FnOnce(&mut View<Screen>)) {
        with_surface(|s| {
            if let Some(view) = s.views.entry(player) {
                change(view);
                refresh(s, player);
            }
        });
    }

    /// `player` opened and has the spare core: it is drawn in its box from now on. Main thread only.
    pub fn draw(player: PlayerId) {
        with_surface(|s| s.views.open(player));
        subsurface::hand_over(SPARE, player);
        with_surface(|s| refresh(s, player));
    }

    /// `player` stopped: its core is the spare now (`keep`), or is destroyed here. Its box stays, until `forget`. Main thread
    /// only, with no lock held.
    pub fn retire(player: PlayerId, keep: bool) {
        let Some(left_over) = with_surface(|s| s.views.close(player, keep)) else { return };
        if keep {
            subsurface::hand_over(player, SPARE);
            subsurface::place(SPARE, None, (0, 0), geometry::Geometry::default());
        } else {
            // The render thread frees its render context while the core is still alive.
            subsurface::stop(player);
        }
        if let Some(mut screen) = left_over {
            free(&mut screen);
            if let (Some(area), Some(overlay)) = (screen.area, with_surface(|s| s.overlay.clone())) {
                overlay.remove(&area);
            }
        }
        with_surface(|s| refresh(s, player));
    }

    /// `player` closed: its box goes. Main thread only.
    pub fn forget(player: PlayerId) {
        with_surface(|s| {
            s.views.forget(player);
            refresh(s, player);
        });
    }

    /// Every player closed. Main thread only.
    pub fn forget_all() {
        with_surface(|s| {
            s.views.forget_all();
            restack(s);
            apply_visibility(s);
            s.holder.queue_draw();
        });
    }

    /// After a change to `player`'s view: puts its video where it belongs and redraws it when visible.
    fn refresh(s: &mut Surface, player: PlayerId) {
        if subsurface::active() {
            place_subsurface(s, player);
        } else if let Some(view) = s.views.views.get_mut(&player) {
            place_area(view);
        }
        restack(s);
        apply_visibility(s);
        if let Some(view) = s.views.views.get(&player) {
            queue_area_render(view);
        }
    }

    fn fail(message: String) {
        log::error!("native player: {message}");
        READY.store(false, Ordering::SeqCst);
        player::emit_fatal(&player::open_players(), &message);
    }

    /// Puts a GLArea under `window`'s WebView (Linux, and only when libmpv loads). Safe to call from any thread: the
    /// GTK work runs on the main thread.
    pub fn install<R: Runtime>(window: &WebviewWindow<R>) {
        if ffi::libmpv().is_none() {
            log::info!("native player: libmpv is not available; no video surface");
            return;
        }
        player::set_emitter(window.app_handle().clone());
        // Inline at startup (setup runs on the main thread), so the WebView is never shown outside the overlay.
        if gtk::is_initialized_main_thread() {
            return install_now(window);
        }
        let w = window.clone();
        if let Err(e) = window.run_on_main_thread(move || install_now(&w)) {
            log::error!("native player: could not reach the main thread: {e}");
        }
    }

    fn install_now<R: Runtime>(window: &WebviewWindow<R>) {
        let _ = MAIN_THREAD.set(std::thread::current().id());
        let vbox = match window.default_vbox() {
            Ok(v) => v,
            Err(e) => return fail(format!("no window box: {e}")),
        };
        // The overlay's main child is an always-visible box that sizes it and paints what the page leaves transparent
        // (`draw_holder`): black bars beside a narrower picture on the GL area backend, the holes the subsurfaces show
        // through on the other. The GL areas, when there are any, are the lowest overlay children (`add_area`).
        let holder = gtk::Box::new(gtk::Orientation::Vertical, 0);
        holder.connect_draw(|holder, cr| {
            draw_holder(holder, cr);
            glib::Propagation::Proceed
        });
        // The window going away (closed to the tray, SideChat-only mode) takes the core and the subsurface with it.
        holder.connect_unrealize(|_| release_now());
        let overlay = gtk::Overlay::new();
        overlay.add(&holder);
        let mut moved = 0;
        for child in vbox.children() {
            if child.is::<gtk::MenuBar>() {
                continue;
            }
            vbox.remove(&child);
            overlay.add_overlay(&child);
            overlay.set_overlay_pass_through(&child, false);
            moved += 1;
        }
        SURFACE.with(|s| {
            *s.borrow_mut() = Some(Surface {
                overlay: overlay.clone(),
                holder: holder.clone(),
                webview: None,
                views: Views::default(),
                stacked: Vec::new(),
                active: false,
            })
        });
        if backend() == Backend::GlArea {
            add_area();
        } else {
            holder.connect_realize(on_holder_realize);
        }
        vbox.pack_start(&overlay, true, true, 0);
        overlay.show_all();

        // Keep the WebView opaque until a native video hole opens (see `apply_visibility`). Also re-attach borderless
        // edge resizing directly on the WebView: `tauri-runtime-wry`'s built-in handler checks `parent()?.parent()?`
        // for `GtkWindow`, which breaks once the WebView moves one level deeper inside `GtkOverlay`.
        let configured = window.with_webview(move |wv| {
            use webkit2gtk::WebViewExt;
            let webview = wv.inner();
            webview.set_background_color(&opaque_bg());
            attach_borderless_resize(&webview);
            if crate::diagnostics::perf_log() {
                start_draw_log(&webview);
            }
            SURFACE.with(|s| {
                if let Some(s) = s.borrow_mut().as_mut() {
                    s.webview = Some(webview);
                    apply_visibility(s);
                }
            });
        });
        if let Err(e) = configured {
            log::warn!("native player: could not configure the WebView for the video surface: {e}");
        }
        log::info!("native player: video surface installed under {moved} widget(s)");
    }

    const BORDERLESS_RESIZE_INSET: i32 = 5;

    impl ResizeEdge {
        fn to_gtk_edge(self) -> gtk::gdk::WindowEdge {
            use gtk::gdk::WindowEdge;
            match self {
                Self::North => WindowEdge::North,
                Self::South => WindowEdge::South,
                Self::East => WindowEdge::East,
                Self::West => WindowEdge::West,
                Self::NorthWest => WindowEdge::NorthWest,
                Self::NorthEast => WindowEdge::NorthEast,
                Self::SouthWest => WindowEdge::SouthWest,
                Self::SouthEast => WindowEdge::SouthEast,
            }
        }

        fn cursor_name(self) -> &'static str {
            match self {
                Self::North => "n-resize",
                Self::South => "s-resize",
                Self::East => "e-resize",
                Self::West => "w-resize",
                Self::NorthWest => "nw-resize",
                Self::NorthEast => "ne-resize",
                Self::SouthWest => "sw-resize",
                Self::SouthEast => "se-resize",
            }
        }

        fn cursor_type(self) -> gtk::gdk::CursorType {
            use gtk::gdk::CursorType;
            match self {
                Self::North => CursorType::TopSide,
                Self::South => CursorType::BottomSide,
                Self::East => CursorType::RightSide,
                Self::West => CursorType::LeftSide,
                Self::NorthWest => CursorType::TopLeftCorner,
                Self::NorthEast => CursorType::TopRightCorner,
                Self::SouthWest => CursorType::BottomLeftCorner,
                Self::SouthEast => CursorType::BottomRightCorner,
            }
        }
    }

    fn resizable_toplevel(webview: &webkit2gtk::WebView) -> Option<gtk::Window> {
        let window = webview.toplevel()?.downcast::<gtk::Window>().ok()?;
        if window.is_decorated() || !window.is_resizable() || window.is_maximized() {
            return None;
        }
        if window.window().is_some_and(|w| {
            w.state()
                .intersects(gtk::gdk::WindowState::MAXIMIZED | gtk::gdk::WindowState::FULLSCREEN)
        }) {
            return None;
        }
        Some(window)
    }

    fn hit_test_gdk_window(win: &gtk::gdk::Window, x: f64, y: f64) -> Option<ResizeEdge> {
        let border = f64::from(win.scale_factor().max(1) * BORDERLESS_RESIZE_INSET);
        resize_edge(f64::from(win.width()), f64::from(win.height()), x, y, border)
    }

    /// Restores frameless edge/corner dragging after the WebView is reparented into `GtkOverlay`.
    fn attach_borderless_resize(webview: &webkit2gtk::WebView) {
        use gtk::gdk::{Cursor, EventMask};
        use gtk::glib::Propagation;

        webview.add_events(
            EventMask::POINTER_MOTION_MASK
                | EventMask::BUTTON1_MOTION_MASK
                | EventMask::BUTTON_PRESS_MASK
                | EventMask::TOUCH_MASK
                | EventMask::LEAVE_NOTIFY_MASK,
        );

        let cursor_overridden = Rc::new(Cell::new(false));
        let overridden_motion = cursor_overridden.clone();
        webview.connect_motion_notify_event(move |webview, event| {
            let Some(wv_win) = webview.window() else {
                return Propagation::Proceed;
            };
            if resizable_toplevel(webview).is_none() {
                if overridden_motion.replace(false) {
                    wv_win.set_cursor(None);
                }
                return Propagation::Proceed;
            }
            let (x, y) = event.position();
            let Some(edge) = hit_test_gdk_window(&wv_win, x, y) else {
                if overridden_motion.replace(false) {
                    wv_win.set_cursor(None);
                }
                return Propagation::Proceed;
            };
            let display = wv_win.display();
            let cursor = Cursor::from_name(&display, edge.cursor_name())
                .or_else(|| Cursor::for_display(&display, edge.cursor_type()));
            wv_win.set_cursor(cursor.as_ref());
            overridden_motion.set(true);
            Propagation::Stop
        });

        webview.connect_leave_notify_event(move |webview, _| {
            if cursor_overridden.replace(false) {
                if let Some(wv_win) = webview.window() {
                    wv_win.set_cursor(None);
                }
            }
            Propagation::Proceed
        });

        webview.connect_button_press_event(move |webview, event| {
            if event.button() != 1 {
                return Propagation::Proceed;
            }
            let Some(gdk_win) = resizable_toplevel(webview).and_then(|w| w.window()) else {
                return Propagation::Proceed;
            };
            let (root_x, root_y) = event.root();
            let (win_x, win_y) = gdk_win.position();
            let Some(edge) = hit_test_gdk_window(&gdk_win, root_x - f64::from(win_x), root_y - f64::from(win_y))
            else {
                return Propagation::Proceed;
            };
            gdk_win.begin_resize_drag(edge.to_gtk_edge(), 1, root_x as i32, root_y as i32, event.time());
            Propagation::Stop
        });

        webview.connect_touch_event(move |webview, event| {
            let Some(gdk_win) = resizable_toplevel(webview).and_then(|w| w.window()) else {
                return Propagation::Proceed;
            };
            let Some((root_x, root_y)) = event.root_coords() else {
                return Propagation::Proceed;
            };
            let Some(device) = event.device() else {
                return Propagation::Proceed;
            };
            let (win_x, win_y) = gdk_win.position();
            let Some(edge) = hit_test_gdk_window(&gdk_win, root_x - f64::from(win_x), root_y - f64::from(win_y))
            else {
                return Propagation::Proceed;
            };
            gdk_win.begin_resize_drag_for_device(
                edge.to_gtk_edge(),
                &device,
                0,
                root_x as i32,
                root_y as i32,
                event.time(),
            );
            Propagation::Proceed
        });
    }

    /// Builds a GL area as the overlay's lowest child, under the WebView, for the next player (`place_area` puts it at its
    /// box). Showing it (now, if the window is up) realizes it, which creates the core with its render context. Main thread,
    /// with no borrow of the surface held and no spare screen.
    ///
    /// With graphics acceleration off there is no area, so no native player here and the page plays with hls.js: from the
    /// first GL area on, GTK draws the whole window with OpenGL, hidden area or not. That is what the setting is turned off
    /// to avoid (black, flickering window on X11 with an Intel HD 520, issue #36).
    fn add_area() {
        if !crate::browser::active_acceleration() {
            log::info!("native player: no GL area, graphics acceleration is off");
            return;
        }
        let area = gtk::GLArea::new();
        area.set_auto_render(false);
        area.set_has_alpha(true);
        // Connected before anything is shown: showing realizes the area, and realize must create the render context.
        area.connect_realize(on_realize);
        area.connect_unrealize(|area| {
            // Not when `retire` removes it: then it is no screen's any more.
            if with_surface(|s| s.views.find(|screen| screen.area.as_ref() == Some(area)).is_some()) == Some(true) {
                release_now();
            }
        });
        area.connect_render(|area, _| {
            render(area);
            glib::Propagation::Stop
        });
        area.connect_resize(|area, _, _| {
            if area.is_visible() {
                area.queue_render();
            }
        });
        // The page's rect counts from the left; under an RTL locale GTK would mirror the margin and the alignment.
        area.set_direction(gtk::TextDirection::Ltr);
        area.set_halign(gtk::Align::Start);
        area.set_valign(gtk::Align::Start);
        // Realized (and its GL context made) at once, even though no rect has placed it yet.
        area.set_size_request(1, 1);
        let Some(overlay) = with_surface(|s| {
            s.views.spare = Some(Screen { area: Some(area.clone()), ..Screen::default() });
            s.overlay.clone()
        }) else {
            return;
        };
        overlay.add_overlay(&area);
        overlay.set_overlay_pass_through(&area, true);
        overlay.reorder_overlay(&area, 0);
        area.show();
        // Showing it does not while the window is hidden to the tray.
        if overlay.is_realized() && !area.is_realized() {
            area.realize();
        }
        with_surface(|s| {
            // Its place among the other areas is not the one it has when it gets a player.
            s.stacked.clear();
            apply_visibility(s);
        });
    }

    /// Subsurface backend: the window is up, so its `wl_surface` exists. Creates a subsurface and the core (so the
    /// player reports itself available before the first stream), or falls back to the GL area.
    fn on_holder_realize(holder: &gtk::Box) {
        if backend() != Backend::Subsurface {
            return;
        }
        let prepared = prepare_subsurface(holder);
        // Not inside the realize signal: adding or starting things while the overlay realizes.
        glib::idle_add_local_once(move || {
            if let Err(e) = prepared {
                fall_back(&e);
            }
            let _ = ensure_core();
        });
    }

    /// A subsurface for the next core, under `holder`'s window. With no borrow of the surface held.
    fn prepare_subsurface(holder: &gtk::Box) -> Result<(), String> {
        let top = holder.toplevel().and_then(|t| t.downcast::<gtk::Window>().ok()).ok_or("no toplevel window")?;
        subsurface::prepare(SPARE, &top, place_all_subsurfaces)
    }

    /// A render thread stopped (render thread). After a failure the run goes on with the GL area.
    fn on_render_exit(result: Result<(), String>) {
        let Err(e) = result else { return };
        glib::MainContext::default().invoke(move || {
            // When several stop, the first one has closed every player already.
            if backend() == Backend::Subsurface {
                give_up_subsurfaces(&e);
            }
        });
    }

    /// The subsurface renderer failed: stops every player, frees the cores, tells the page, and builds an area so the next
    /// stream plays there. Main thread, with no lock held.
    fn give_up_subsurfaces(e: &str) {
        log::error!("native player: the subsurface renderer stopped: {e}");
        fall_back(e);
        let players = player::stop_all();
        release_now();
        player::emit_fatal(&players, &format!("The video renderer stopped: {e}"));
        add_area();
    }

    fn on_realize(area: &gtk::GLArea) {
        area.make_current();
        if let Some(e) = area.error() {
            return fail(format!("GL context: {e}"));
        }
        let es = area.context().is_some_and(|c| c.uses_es());
        let gl = match Gl::new(es) {
            Ok(gl) => gl,
            Err(e) => return fail(e),
        };
        with_surface(|s| {
            if let Some((_, screen)) = s.views.find(|screen| screen.area.as_ref() == Some(area)) {
                screen.gl = Some(gl);
            }
        });
        // Failures are reported (fatal event) inside.
        let _ = ensure_core();
        // Now that the GL/mpv context exists, hide the area if no video hole is open yet so GTK does not pay
        // `gdk_cairo_draw_from_gl` readbacks while browsing.
        glib::idle_add_once(|| {
            SURFACE.with(|s| {
                if let Ok(mut s) = s.try_borrow_mut() {
                    if let Some(s) = s.as_mut() {
                        apply_visibility(s);
                    }
                }
            });
        });
    }

    /// Makes sure there is a spare core with its render context for the next player (at startup; on an open while all are in
    /// use, or again if that failed). Main thread only, with no lock held: it can realize a widget. Failures after the
    /// surface is up emit `native-player://fatal`.
    pub fn ensure_core() -> Result<(), String> {
        if has_spare_core() {
            return Ok(());
        }
        if subsurface::active() {
            let Err(e) = create_subsurface_core() else { return Ok(()) };
            if with_surface(|s| s.views.stacking().is_empty()) == Some(false) {
                // Others play on subsurfaces, and one window can't have both.
                give_up_subsurfaces(&e);
                return Err(e);
            }
            subsurface::stop_all();
            fall_back(&e);
        }
        let spare_area = with_surface(|s| s.views.spare.as_ref().map(|screen| (screen.area.clone(), screen.gl.is_some())))
            .ok_or("the video surface is not installed")?;
        match spare_area {
            None if backend() == Backend::GlArea => {
                if !crate::browser::active_acceleration() {
                    // For good, unlike a hidden window. The page may still think it can play here (the subsurface failed with
                    // nothing open), and the player being opened only goes to hls.js on a fatal event.
                    let e = "no renderer while graphics acceleration is off".to_string();
                    fail(e.clone());
                    return Err(e);
                }
                // Realizing the new area creates the core on it (`on_realize` → here again).
                add_area();
                if has_spare_core() {
                    return Ok(());
                }
                Err("the video surface has no renderer".into())
            }
            Some((Some(area), true)) if area.is_realized() => create_core(&area).inspect_err(|e| fail(e.clone())),
            _ => Err("the video surface is not ready".into()),
        }
    }

    fn has_spare_core() -> bool {
        with_surface(|s| s.views.spare.as_ref().is_some_and(|screen| screen.core.is_some())) == Some(true)
    }

    /// A spare core with its render context on its subsurface's render thread (no GL context here).
    fn create_subsurface_core() -> Result<(), String> {
        if !subsurface::prepared(SPARE) {
            let holder = with_surface(|s| s.holder.clone()).ok_or("the video surface is not installed")?;
            prepare_subsurface(&holder)?;
        }
        let session = Arc::new(MpvSession::new(crate::browser::active_decode()).map_err(|e| format!("mpv: {e}"))?);
        protocol::register(&session)?;
        subsurface::start_render(SPARE, session.clone(), on_render_exit, |_| {
            glib::MainContext::default().invoke(queue_holder_draw);
        })?;
        player::add_spare(session.clone());
        with_surface(|s| s.views.spare = Some(Screen { core: Some(session), ..Screen::default() }));
        READY.store(true, Ordering::SeqCst);
        log::info!("native player: render context created on the subsurface's render thread");
        Ok(())
    }

    /// The core of the spare screen, whose area this is.
    fn create_core(area: &gtk::GLArea) -> Result<(), String> {
        let lib = ffi::libmpv().ok_or("libmpv is not available")?;
        let session =
            MpvSession::new(crate::browser::active_decode()).map_err(|e| format!("mpv: {e}"))?;
        // Dropping the session on these errors is fine: no render context exists yet.
        protocol::register(&session)?;
        area.make_current();
        let redraw = Arc::new(Redraw { area: area.downgrade().into(), pending: AtomicBool::new(false) });
        let ctx = create_render_context_with(lib, &session, on_update, Arc::as_ptr(&redraw) as *mut c_void)?;
        let session = Arc::new(session);
        player::add_spare(session.clone());
        with_surface(|s| {
            if let Some(screen) = s.views.spare.as_mut() {
                screen.render = Some(ctx);
                screen.redraw = Some(redraw);
                screen.core = Some(session);
            }
        });
        READY.store(true, Ordering::SeqCst);
        log::info!("native player: render context created");
        area.queue_render();
        Ok(())
    }

    /// mpv's OpenGL render context on the GL context current on this thread; mpv calls `update(update_ctx)` from its
    /// own threads when it has a new frame. `update_ctx` must outlive the context (or the callback be cleared first).
    pub fn create_render_context_with(
        lib: &Libmpv,
        session: &MpvSession,
        update: unsafe extern "C" fn(*mut c_void),
        update_ctx: *mut c_void,
    ) -> Result<*mut ffi::mpv_render_context, String> {
        let mut init = mpv_opengl_init_params {
            get_proc_address: Some(gl::mpv_get_proc_address),
            get_proc_address_ctx: std::ptr::null_mut(),
        };
        let mut params = [
            mpv_render_param {
                type_: ffi::MPV_RENDER_PARAM_API_TYPE,
                data: ffi::MPV_RENDER_API_TYPE_OPENGL.as_ptr() as *mut c_void,
            },
            mpv_render_param {
                type_: ffi::MPV_RENDER_PARAM_OPENGL_INIT_PARAMS,
                data: (&mut init as *mut mpv_opengl_init_params).cast(),
            },
            mpv_render_param {
                type_: ffi::MPV_RENDER_PARAM_INVALID,
                data: std::ptr::null_mut(),
            },
        ];
        let mut ctx = std::ptr::null_mut();
        let rc = session
            .with_raw(|h| {
                // SAFETY: a live handle under the session's read lock; the params outlive the call (mpv copies them);
                // the GLArea's context is current on this thread.
                unsafe { (lib.mpv_render_context_create)(&mut ctx, h, params.as_mut_ptr()) }
            })
            .ok_or("mpv session is shut down")?;
        if rc < 0 || ctx.is_null() {
            // SAFETY: mpv_error_string returns a static NUL-terminated string for any code.
            let msg = unsafe { CStr::from_ptr((lib.mpv_error_string)(rc)) }.to_string_lossy();
            return Err(format!("mpv render context: {msg}"));
        }
        // SAFETY: a context we just created; `update_ctx` outlives it.
        unsafe {
            (lib.mpv_render_context_set_update_callback)(ctx, Some(update), update_ctx)
        };
        Ok(ctx)
    }

    /// Consumes a video frame into a tiny 2×2 offscreen FBO while the screen's GLArea is hidden (e.g. player scrolled off-screen
    /// with audio still playing), so mpv never stalls waiting for a render call and GTK never invalidates the window.
    fn drain_hidden_frame(screen: &mut Screen) {
        let Some(area) = screen.area.as_ref().filter(|a| a.is_realized()) else { return };
        let (Some(lib), Some(ctx), Some(gl)) = (ffi::libmpv(), screen.render, screen.gl.as_mut()) else {
            return;
        };
        area.make_current();
        // SAFETY: our live render context, on the main thread with the GLArea's GL context current.
        let flags = unsafe { (lib.mpv_render_context_update)(ctx) };
        if (flags & 1) == 0 {
            return;
        }
        if let Some(fbo) = gl.target(2, 2) {
            let mut target = mpv_opengl_fbo {
                fbo,
                w: 2,
                h: 2,
                internal_format: gl::GL_RGBA8 as c_int,
            };
            let mut flip: c_int = 1;
            let mut params = [
                mpv_render_param {
                    type_: ffi::MPV_RENDER_PARAM_OPENGL_FBO,
                    data: (&mut target as *mut mpv_opengl_fbo).cast(),
                },
                mpv_render_param {
                    type_: ffi::MPV_RENDER_PARAM_FLIP_Y,
                    data: (&mut flip as *mut c_int).cast(),
                },
                mpv_render_param {
                    type_: ffi::MPV_RENDER_PARAM_INVALID,
                    data: std::ptr::null_mut(),
                },
            ];
            // SAFETY: as above; the params outlive the call and the context is current.
            unsafe {
                (lib.mpv_render_context_render)(ctx, params.as_mut_ptr());
            }
        }
    }

    /// mpv has a new frame (any mpv thread, possibly inside a render call): schedule a redraw, nothing else.
    unsafe extern "C" fn on_update(ctx: *mut c_void) {
        let redraw = ctx as *const Redraw;
        // SAFETY: the `Redraw` its screen keeps until it has cleared this callback; the count taken here is given back by
        // the `Arc` made of it.
        let redraw = unsafe {
            Arc::increment_strong_count(redraw);
            Arc::from_raw(redraw)
        };
        if !redraw.pending.swap(true, Ordering::SeqCst) {
            // Always queued, never run inline: the render handler may be on the stack with the surface borrowed.
            glib::idle_add_once(move || {
                redraw.pending.store(false, Ordering::SeqCst);
                let Some(area) = redraw.area.upgrade() else { return };
                if area.is_visible() {
                    return area.queue_render();
                }
                SURFACE.with(|s| {
                    let Ok(mut s) = s.try_borrow_mut() else { return };
                    let screen = s.as_mut().and_then(|s| s.views.find(|screen| screen.area.as_ref() == Some(&area)));
                    if let Some((_, screen)) = screen {
                        drain_hidden_frame(screen);
                    }
                });
            });
        }
    }

    fn render(area: &gtk::GLArea) {
        AREA_RENDERS.fetch_add(1, Ordering::Relaxed);
        SURFACE.with(|s| {
            let mut s = s.borrow_mut();
            let Some(s) = s.as_mut() else { return };
            let Some((page_rect, screen)) = s.views.find(|screen| screen.area.as_ref() == Some(area)) else { return };
            let Some(gl) = screen.gl.as_mut() else { return };
            let scale = area.scale_factor().max(1);
            let (w, h) = (
                area.allocated_width() * scale,
                area.allocated_height() * scale,
            );
            let framebuffer = gl.bound_framebuffer();
            // In the area's own coordinates: it sits at `placed`, not at the window's origin.
            let rect = match screen.placed {
                Some(b) => relative_to(&page_rect, &b),
                None => CssRect::default(),
            };
            let viewport = gl_viewport(&rect, f64::from(scale), h);
            let scissor = gl_scissor(&rect, f64::from(scale), h);
            let mut drawn = false;
            if let (Some(lib), Some(ctx)) = (ffi::libmpv(), screen.render) {
                // SAFETY: our live render context, on the thread that created it.
                unsafe { (lib.mpv_render_context_update)(ctx) };
                // A hidden player still takes its frames (tiny target), so mpv's video output never waits on us.
                let (tw, th) = (viewport.2.max(2), viewport.3.max(2));
                if let Some(fbo) = gl.target(tw, th) {
                    let mut target = mpv_opengl_fbo {
                        fbo,
                        w: tw,
                        h: th,
                        internal_format: gl::GL_RGBA8 as c_int,
                    };
                    let mut flip: c_int = 1;
                    let mut params = [
                        mpv_render_param {
                            type_: ffi::MPV_RENDER_PARAM_OPENGL_FBO,
                            data: (&mut target as *mut mpv_opengl_fbo).cast(),
                        },
                        mpv_render_param {
                            type_: ffi::MPV_RENDER_PARAM_FLIP_Y,
                            data: (&mut flip as *mut c_int).cast(),
                        },
                        mpv_render_param {
                            type_: ffi::MPV_RENDER_PARAM_INVALID,
                            data: std::ptr::null_mut(),
                        },
                    ];
                    // SAFETY: as above; the params outlive the call and the GLArea's context is current.
                    let rc = unsafe { (lib.mpv_render_context_render)(ctx, params.as_mut_ptr()) };
                    drawn = rc >= 0;
                }
            }
            let viewport = if drawn { viewport } else { (0, 0, 0, 0) };
            gl.present(
                framebuffer,
                w,
                h,
                viewport,
                scissor,
                (page_rect.radius * f64::from(scale)) as f32,
            );
        });
    }

    /// Stops playback and frees the render contexts, then the mpv cores, before the process exits: left running, the core
    /// thread crashed the app while exit tore down the libraries under it (SIGSEGV in `core` on the updater's restart,
    /// 2026-12-18). Any thread; a no-op before the surface exists and on every call after the first.
    pub fn release() {
        let _ = on_main(release_now);
    }

    /// The release itself (main thread): the render contexts first, with their cores still alive, then the cores. Safe to
    /// repeat.
    fn release_now() {
        READY.store(false, Ordering::SeqCst);
        player::teardown();
        // The render threads free their render contexts while the cores are still alive.
        subsurface::stop_all();
        let mut screens = with_surface(|s| {
            s.stacked.clear();
            s.views.take_screens()
        })
        .unwrap_or_default();
        let released = screens.iter().any(|screen| screen.core.is_some());
        for screen in &mut screens {
            free(screen);
        }
        // One area stays the spare: a window realized again starts with it.
        let area = screens.into_iter().find(|screen| screen.area.is_some());
        with_surface(|s| s.views.spare = area);
        if released {
            log::info!("native player: video surface released");
        }
    }

    /// Frees what draws the screen, with its core still alive, then the core. On the subsurface backend the render thread
    /// must have stopped. Main thread, with no lock held.
    fn free(screen: &mut Screen) {
        if let Some(area) = screen.area.as_ref().filter(|a| a.is_realized()) {
            area.make_current();
        }
        if let (Some(ctx), Some(lib), Some(core)) = (screen.render.take(), ffi::libmpv(), screen.core.as_ref()) {
            let _ = core.with_raw(|_| {
                // SAFETY: our render context, freed once, with its core alive (read lock) and the context current.
                unsafe {
                    (lib.mpv_render_context_set_update_callback)(ctx, None, std::ptr::null_mut());
                    (lib.mpv_render_context_free)(ctx);
                }
            });
        }
        screen.redraw = None;
        if let Some(gl) = screen.gl.take() {
            gl.destroy();
        }
        if let Some(core) = screen.core.take() {
            core.shutdown();
        }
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

    /// The body of `fn name` in this file (up to the next line that closes a function at its indent).
    fn body_of<'a>(source: &'a str, signature: &str) -> &'a str {
        let rest = source.split(signature).nth(1).unwrap_or_else(|| panic!("{signature} not found"));
        // Up to the closing brace at the function's indent, whatever the line endings (CRLF on a Windows checkout).
        let end = rest.find("\n    }\n").into_iter().chain(rest.find("\n    }\r\n")).min().unwrap_or(rest.len());
        &rest[..end]
    }

    /// A Windows checkout has CRLF line endings: the body still ends at its function's closing brace.
    #[test]
    fn body_of_ends_at_the_closing_brace_with_crlf() {
        let source = "    fn a() {\r\n        one();\r\n    }\r\n    fn b() {\r\n        two();\r\n    }\r\n";
        let body = body_of(source, "fn a(");
        assert!(body.contains("one()") && !body.contains("two()"), "{body:?}");
    }

    #[test]
    fn subsurface_is_per_window_source_scan() {
        let source = include_str!("surface.rs");
        let install = body_of(source, "fn install_now<");
        assert!(install.contains("holder.connect_unrealize(|_| release_now())"), "the holder's unrealize releases");
        assert!(install.contains("holder.connect_realize(on_holder_realize)"), "the holder's realize prepares");
        assert!(body_of(source, "fn on_holder_realize(").contains("prepare_subsurface("));
        for signature in ["fn release_now()", "pub fn retire("] {
            let body = body_of(source, signature);
            let stop = body.find("subsurface::stop").expect("stops the subsurface");
            let free = body.find("free(").expect("frees the screen");
            assert!(stop < free, "{signature}: the render thread frees its render context before the core goes");
        }
    }

    #[test]
    fn a_render_context_goes_before_its_core_source_scan() {
        let body = body_of(include_str!("surface.rs"), "fn free(");
        let context = body.find("mpv_render_context_free").expect("frees the render context");
        let core = body.find("core.shutdown()").expect("destroys the core");
        assert!(context < core);
    }

    #[test]
    fn glarea_is_only_built_on_the_glarea_backend_source_scan() {
        let source = include_str!("surface.rs");
        let install = body_of(source, "fn install_now<");
        assert!(install.contains("if backend() == Backend::GlArea"), "install_now decides by the backend");
        assert_eq!(install.matches("add_area(").count(), 1, "install_now adds the area once, on the GL area backend");
        assert!(body_of(source, "fn give_up_subsurfaces(").contains("add_area("));
    }

    #[test]
    fn render_failure_reports_fatal_and_falls_back_source_scan() {
        let source = include_str!("surface.rs");
        let exit = body_of(source, "fn on_render_exit(");
        assert!(exit.contains("backend() == Backend::Subsurface"), "a second renderer's failure finds the first one's fallback");
        assert!(exit.contains("give_up_subsurfaces("));
        let body = body_of(source, "fn give_up_subsurfaces(");
        let fall = body.find("fall_back(").expect("falls back");
        let close = body.find("player::stop_all()").expect("stops mpv");
        let fatal = body.find("player::emit_fatal(").expect("tells the page");
        assert!(fall < close && close < fatal, "fall back, stop mpv, then report");
    }

    #[test]
    fn floating_players_are_above_the_page_in_opening_order() {
        assert_eq!(stacking(&[(5, 1), (7, 0), (9, 1), (2, 0)]), [7, 2, 5, 9]);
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

    /// Opens `player` with a new screen, as the surface does: made as the spare, then handed over.
    fn open(v: &mut Views<&'static str>, player: PlayerId, screen: &'static str) {
        assert!(v.spare.is_none());
        v.spare = Some(screen);
        v.open(player);
        assert!(v.spare.is_none());
    }

    #[test]
    fn a_late_rect_makes_no_view() {
        let shown = rect(0.0, 0.0, 640.0, 360.0, true);
        let mut v = Views::default();
        open(&mut v, 1, "a");
        v.entry(1).unwrap().rect = shown;
        assert!(v.any_visible());
        assert_eq!(v.close(1, true), None);
        v.forget(1);
        assert!(v.entry(1).is_none(), "the player closed");
        assert!(v.views.is_empty() && !v.any_visible());
        // One that closed before it ever opened, and what is no player.
        v.entry(2).unwrap().rect = shown;
        v.forget(2);
        assert!(v.entry(2).is_none() && v.entry(0).is_none());
        // A new page numbers its players from 1 again.
        v.forget_all();
        assert!(v.entry(1).is_some());
    }

    #[test]
    fn a_player_placed_before_it_opens_waits_without_a_screen() {
        let mut v = Views::default();
        let waiting = v.entry(2).unwrap();
        waiting.rect = rect(0.0, 0.0, 640.0, 360.0, true);
        waiting.fit = Fit::Zoom;
        assert!(v.any_visible(), "black waits there for the picture");
        assert!(v.stacking().is_empty());
        open(&mut v, 2, "a");
        let view = &v.views[&2];
        assert_eq!((view.screen, view.fit, view.rect.w), (Some("a"), Fit::Zoom, 640.0));
        assert_eq!(v.stacking(), [2]);
    }

    #[test]
    fn a_closed_players_screen_is_kept_once() {
        let mut v = Views::default();
        open(&mut v, 1, "a");
        open(&mut v, 2, "b");
        assert_eq!(v.close(1, true), None);
        assert_eq!(v.close(2, false), Some("b"), "one too many: to be freed");
        assert_eq!(v.spare, Some("a"));
        v.open(3);
        assert_eq!((v.views[&3].screen, v.spare), (Some("a"), None));
        // A spare whose core could not be made is replaced, and must be freed too.
        v.spare = Some("broken");
        assert_eq!(v.close(3, true), Some("broken"));
        assert_eq!(v.take_screens(), ["a"]);
    }

    #[test]
    fn views_stack_by_z_then_by_when_they_opened() {
        let mut v = Views::default();
        for (player, screen) in [(4, "a"), (3, "b"), (6, "c")] {
            open(&mut v, player, screen);
        }
        assert_eq!(v.stacking(), [4, 3, 6]);
        v.entry(4).unwrap().rect.z = 1;
        assert_eq!(v.stacking(), [3, 6, 4]);
        v.entry(4).unwrap().rect.z = 0;
        assert_eq!(v.stacking(), [4, 3, 6]);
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
}

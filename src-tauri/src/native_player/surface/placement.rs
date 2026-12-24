//! Puts each player's video where the page wants it, on either backend, and keeps the WebView opaque while none shows.

use gtk::prelude::*;

use super::cores::free;
use super::rect::{area_box, aspect_for, surface_visible, AreaBox, CssRect, Fit};
use super::state::{try_with_surface, with_surface, Screen, Surface};
use super::views::View;
use crate::native_player::owner::{slot_of, spare_of};
use crate::native_player::players::PlayerId;
use crate::native_player::subsurface::{self, geometry};

/// Matches `backgroundColor: "#0b0b0c"` in `tauri.conf.json`. Keeping the WebView opaque whenever no native video
/// hole is open avoids GTK3 alpha-compositing and `gdk_cairo_draw_from_gl` readbacks on every scroll frame.
pub(super) fn opaque_bg() -> gtk::gdk::RGBA {
    gtk::gdk::RGBA::new(11.0 / 255.0, 11.0 / 255.0, 12.0 / 255.0, 1.0)
}

fn transparent_bg() -> gtk::gdk::RGBA {
    gtk::gdk::RGBA::new(0.0, 0.0, 0.0, 0.0)
}

/// `player`'s video has another aspect (a stream opened or switched): fits its area to the picture again. Main thread
/// only.
pub fn set_picture_aspect(player: PlayerId, aspect: Option<f64>) {
    with_surface(slot_of(player), |s| {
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
pub(super) fn place_all_subsurfaces(slot: u32) {
    try_with_surface(slot, |s| {
        if subsurface::active(slot) {
            for player in s.views.stacking() {
                place_subsurface(s, player);
            }
            s.stacked.clear();
            restack(slot, s);
        }
    });
}

/// Puts the videos in the order the page wants them, when that changed.
fn restack(slot: u32, s: &mut Surface) {
    let order = s.views.stacking();
    if order == s.stacked {
        return;
    }
    if subsurface::active(slot) {
        subsurface::restack(slot, &order);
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
pub(super) fn queue_holder_draw(slot: u32) {
    try_with_surface(slot, |s| s.holder.queue_draw());
}

/// Paints the holder: see `geometry::holder_paint`.
pub(super) fn draw_holder(slot: u32, holder: &gtk::Box, cr: &gtk::cairo::Context) {
    let scale = holder.scale_factor();
    let (mut clear, mut waiting) = (Vec::new(), Vec::new());
    try_with_surface(slot, |s| {
        for (&player, view) in &s.views.views {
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
    match geometry::holder_paint(subsurface::active(slot), clear) {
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
pub(super) fn apply_visibility(s: &mut Surface) {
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
    with_surface(slot_of(player), |s| s.views.views.get(&player).map(|view| view.fit)).flatten().unwrap_or_default()
}

fn change_view(player: PlayerId, change: impl FnOnce(&mut View<Screen>)) {
    with_surface(slot_of(player), |s| {
        if let Some(view) = s.views.entry(player) {
            change(view);
            refresh(s, player);
        }
    });
}

/// `player` opened and has the spare core: it is drawn in its box from now on. Main thread only.
pub fn draw(player: PlayerId) {
    let slot = slot_of(player);
    with_surface(slot, |s| s.views.open(player));
    subsurface::hand_over(spare_of(slot), player);
    with_surface(slot, |s| refresh(s, player));
}

/// `player` stopped: its core is the spare now (`keep`), or is destroyed here. Its box stays, until `forget`. Main thread
/// only, with no lock held.
pub fn retire(player: PlayerId, keep: bool) {
    let slot = slot_of(player);
    let Some(left_over) = with_surface(slot, |s| s.views.close(player, keep)) else { return };
    if keep {
        subsurface::hand_over(player, spare_of(slot));
        subsurface::place(spare_of(slot), None, (0, 0), geometry::Geometry::default());
    } else {
        // The render thread frees its render context while the core is still alive.
        subsurface::stop(player);
    }
    if let Some(mut screen) = left_over {
        free(&mut screen);
        if let (Some(area), Some(overlay)) = (screen.area, with_surface(slot, |s| s.overlay.clone())) {
            overlay.remove(&area);
        }
    }
    with_surface(slot, |s| refresh(s, player));
}

/// `player` closed: its box goes. Main thread only.
pub fn forget(player: PlayerId) {
    with_surface(slot_of(player), |s| {
        s.views.forget(player);
        refresh(s, player);
    });
}

/// Every player of the window in `slot` closed. Main thread only.
pub fn forget_window(slot: u32) {
    with_surface(slot, |s| {
        s.views.forget_window(slot);
        restack(slot, s);
        apply_visibility(s);
        s.holder.queue_draw();
    });
}

/// After a change to `player`'s view: puts its video where it belongs and redraws it when visible.
fn refresh(s: &mut Surface, player: PlayerId) {
    let slot = slot_of(player);
    if subsurface::active(slot) {
        place_subsurface(s, player);
    } else if let Some(view) = s.views.views.get_mut(&player) {
        place_area(view);
    }
    restack(slot, s);
    apply_visibility(s);
    if let Some(view) = s.views.views.get(&player) {
        queue_area_render(view);
    }
}

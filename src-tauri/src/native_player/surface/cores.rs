//! The mpv cores and what draws them: made for the next player, given up when the subsurface renderer fails, and freed in
//! the order mpv needs (the render context first, then its core).

use std::ffi::c_void;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use gtk::prelude::*;

use super::placement::{apply_visibility, place_all_subsurfaces, queue_holder_draw};
use super::render::{create_render_context_with, on_update, render};
use super::state::{fail, on_main, set_ready, slots, try_with_surface, with_surface, Redraw, Screen};
use crate::native_player::backend::{backend, fall_back, Backend};
use crate::native_player::ffi;
use crate::native_player::gl::Gl;
use crate::native_player::mpv::MpvSession;
use crate::native_player::owner::spare_of;
use crate::native_player::subsurface;
use crate::native_player::{player, protocol};

/// Builds a GL area as the overlay's lowest child, under the WebView, for the next player in the window in `slot`
/// (`place_area` puts it at its box). Showing it (now, if the window is up) realizes it, which creates the core with its
/// render context. Main thread, with no borrow of the surface held and no spare screen.
///
/// With graphics acceleration off there is no area, so no native player here and the page plays with hls.js: from the
/// first GL area on, GTK draws the whole window with OpenGL, hidden area or not. That is what the setting is turned off
/// to avoid (black, flickering window on X11 with an Intel HD 520, issue #36).
pub(super) fn add_area(slot: u32) {
    if with_surface(slot, |s| s.only_subsurface) != Some(false) {
        return;
    }
    if !crate::browser::active_acceleration() {
        log::info!("native player: no GL area, graphics acceleration is off");
        return;
    }
    let area = gtk::GLArea::new();
    area.set_auto_render(false);
    area.set_has_alpha(true);
    // Connected before anything is shown: showing realizes the area, and realize must create the render context.
    area.connect_realize(move |area| on_realize(slot, area));
    area.connect_unrealize(move |area| {
        // Not when `retire` removes it: then it is no screen's any more.
        if with_surface(slot, |s| s.views.find(|screen| screen.area.as_ref() == Some(area)).is_some()) == Some(true) {
            release_now(slot);
        }
    });
    area.connect_render(move |area, _| {
        render(slot, area);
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
    let Some(overlay) = with_surface(slot, |s| {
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
    with_surface(slot, |s| {
        // Its place among the other areas is not the one it has when it gets a player.
        s.stacked.clear();
        apply_visibility(s);
    });
}

/// Subsurface backend: the window is up, so its `wl_surface` exists. In the main window a subsurface and the core are
/// created now (so the player reports itself available before the first stream), or it falls back to the GL area. Another
/// window opens its one player at once, which then creates them.
pub(super) fn on_holder_realize(slot: u32, holder: &gtk::Box) {
    if backend() != Backend::Subsurface {
        return;
    }
    if slot != 0 {
        return set_ready(slot, true);
    }
    let prepared = prepare_subsurface(slot, holder);
    // Not inside the realize signal: adding or starting things while the overlay realizes.
    glib::idle_add_local_once(move || {
        if let Err(e) = prepared {
            no_subsurface(slot, &e);
        }
        let _ = ensure_core(slot);
    });
}

/// A subsurface for the next core, under `holder`'s window. With no borrow of the surfaces held.
fn prepare_subsurface(slot: u32, holder: &gtk::Box) -> Result<(), String> {
    let top = holder.toplevel().and_then(|t| t.downcast::<gtk::Window>().ok()).ok_or("no toplevel window")?;
    subsurface::prepare(spare_of(slot), &top, move || place_all_subsurfaces(slot))
}

/// The window in `slot` can't have a subsurface for its next player: from now on videos are on GL areas. Whether every
/// player was closed for it, because others play, or may, on subsurfaces: a run has one backend.
fn no_subsurface(slot: u32, e: &str) -> bool {
    if slots().len() > 1 || with_surface(slot, |s| s.views.stacking().is_empty()) == Some(false) {
        give_up_subsurfaces(e);
        return true;
    }
    subsurface::stop_all(slot);
    fall_back(e);
    false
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

/// The subsurface renderer failed: stops every player in every window, frees the cores, tells the pages, and builds areas so
/// the next stream plays there. Main thread, with no lock held.
fn give_up_subsurfaces(e: &str) {
    log::error!("native player: the subsurface renderer stopped: {e}");
    fall_back(e);
    let players = player::stop_all();
    for slot in slots() {
        release_now(slot);
    }
    player::emit_fatal(&players, &format!("The video renderer stopped: {e}"));
    for slot in slots() {
        add_area(slot);
    }
}

fn on_realize(slot: u32, area: &gtk::GLArea) {
    area.make_current();
    if let Some(e) = area.error() {
        return fail(slot, format!("GL context: {e}"));
    }
    let es = area.context().is_some_and(|c| c.uses_es());
    let gl = match Gl::new(es) {
        Ok(gl) => gl,
        Err(e) => return fail(slot, e),
    };
    with_surface(slot, |s| {
        if let Some((_, screen)) = s.views.find(|screen| screen.area.as_ref() == Some(area)) {
            screen.gl = Some(gl);
        }
    });
    // Failures are reported (fatal event) inside.
    let _ = ensure_core(slot);
    // Now that the GL/mpv context exists, hide the area if no video hole is open yet so GTK does not pay
    // `gdk_cairo_draw_from_gl` readbacks while browsing.
    glib::idle_add_once(move || {
        try_with_surface(slot, apply_visibility);
    });
}

/// Makes sure the window in `slot` has a spare core with its render context for the next player (at startup; on an open
/// while all are in use, or again if that failed). Main thread only, with no lock held: it can realize a widget. Failures
/// after the surface is up emit `native-player://fatal`.
pub fn ensure_core(slot: u32) -> Result<(), String> {
    if has_spare_core(slot) {
        return Ok(());
    }
    if backend() == Backend::Subsurface && with_surface(slot, |s| s.holder.is_realized()) == Some(true) {
        let Err(e) = create_subsurface_core(slot) else { return Ok(()) };
        if no_subsurface(slot, &e) {
            return Err(e);
        }
    }
    let only_subsurface = with_surface(slot, |s| s.only_subsurface).unwrap_or_default();
    let spare_area = with_surface(slot, |s| s.views.spare.as_ref().map(|screen| (screen.area.clone(), screen.gl.is_some())))
        .ok_or("the video surface is not installed")?;
    match spare_area {
        None if backend() == Backend::GlArea => {
            if only_subsurface || !crate::browser::active_acceleration() {
                // For good, unlike a hidden window. The page may still think it can play here (the subsurface failed with
                // nothing open), and the player being opened only goes to hls.js on a fatal event.
                let why = if only_subsurface { "in this window without subsurfaces" } else { "while graphics acceleration is off" };
                let e = format!("no renderer {why}");
                fail(slot, e.clone());
                return Err(e);
            }
            // Realizing the new area creates the core on it (`on_realize` → here again).
            add_area(slot);
            if has_spare_core(slot) {
                return Ok(());
            }
            Err("the video surface has no renderer".into())
        }
        Some((Some(area), true)) if area.is_realized() => create_core(slot, &area).inspect_err(|e| fail(slot, e.clone())),
        _ => Err("the video surface is not ready".into()),
    }
}

fn has_spare_core(slot: u32) -> bool {
    with_surface(slot, |s| s.views.spare.as_ref().is_some_and(|screen| screen.core.is_some())) == Some(true)
}

/// A spare core with its render context on its subsurface's render thread (no GL context here).
fn create_subsurface_core(slot: u32) -> Result<(), String> {
    let spare = spare_of(slot);
    if !subsurface::prepared(spare) {
        let holder = with_surface(slot, |s| s.holder.clone()).ok_or("the video surface is not installed")?;
        prepare_subsurface(slot, &holder)?;
    }
    let session = Arc::new(MpvSession::new(crate::browser::active_decode()).map_err(|e| format!("mpv: {e}"))?);
    protocol::register(&session)?;
    subsurface::start_render(spare, session.clone(), on_render_exit, move |_| {
        glib::MainContext::default().invoke(move || queue_holder_draw(slot));
    })?;
    player::add_spare(slot, session.clone());
    with_surface(slot, |s| s.views.spare = Some(Screen { core: Some(session), ..Screen::default() }));
    set_ready(slot, true);
    log::info!("native player: render context created on the subsurface's render thread");
    Ok(())
}

/// The core of the spare screen, whose area this is.
fn create_core(slot: u32, area: &gtk::GLArea) -> Result<(), String> {
    let lib = ffi::libmpv().ok_or("libmpv is not available")?;
    let session =
        MpvSession::new(crate::browser::active_decode()).map_err(|e| format!("mpv: {e}"))?;
    // Dropping the session on these errors is fine: no render context exists yet.
    protocol::register(&session)?;
    area.make_current();
    let redraw = Arc::new(Redraw { slot, area: area.downgrade().into(), pending: AtomicBool::new(false) });
    let ctx = create_render_context_with(lib, &session, on_update, Arc::as_ptr(&redraw) as *mut c_void)?;
    let session = Arc::new(session);
    player::add_spare(slot, session.clone());
    with_surface(slot, |s| {
        if let Some(screen) = s.views.spare.as_mut() {
            screen.render = Some(ctx);
            screen.redraw = Some(redraw);
            screen.core = Some(session);
        }
    });
    set_ready(slot, true);
    log::info!("native player: render context created");
    area.queue_render();
    Ok(())
}

/// Stops playback in every window and frees the render contexts, then the mpv cores, before the process exits: left running, the core
/// thread crashed the app while exit tore down the libraries under it (SIGSEGV in `core` on the updater's restart,
/// 2026-12-18). Any thread; a no-op before the surface exists and on every call after the first.
pub fn release() {
    let _ = on_main(|| slots().into_iter().for_each(release_now));
}

/// The release of the window in `slot` (main thread): the render contexts first, with their cores still alive, then the cores. Safe to
/// repeat.
pub(super) fn release_now(slot: u32) {
    set_ready(slot, false);
    player::teardown(slot);
    // The render threads free their render contexts while the cores are still alive.
    subsurface::stop_all(slot);
    let mut screens = with_surface(slot, |s| {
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
    with_surface(slot, |s| s.views.spare = area);
    if released {
        log::info!("native player: video surface released");
    }
}

/// Frees what draws the screen, with its core still alive, then the core. On the subsurface backend the render thread
/// must have stopped. Main thread, with no lock held.
pub(super) fn free(screen: &mut Screen) {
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

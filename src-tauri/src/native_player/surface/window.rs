//! Moves the window's WebView into an overlay above the videos.

use std::sync::atomic::{AtomicU64, Ordering};

use gtk::prelude::*;
use tauri::{Manager, Runtime, WebviewWindow};

use super::cores::{add_area, on_holder_realize, release_now};
use super::placement::{apply_visibility, draw_holder, opaque_bg};
use super::resize::attach_borderless_resize;
use super::state::{fail, with_surface, Surface, MAIN_THREAD, SURFACES};
use super::views::Views;
use crate::native_player::backend::{backend, Backend};
use crate::native_player::owner::owners;
use crate::native_player::subsurface::render_loop::VIDEO_RENDERS;
use crate::native_player::{ffi, player};

/// Draws of the WebView widget since the last perf log line (`SIDEKICK_PERF_LOG`).
static WEBVIEW_DRAWS: AtomicU64 = AtomicU64::new(0);

fn start_draw_log(slot: u32, webview: &webkit2gtk::WebView) {
    use gtk::prelude::WidgetExt;
    webview.connect_draw(|_, _| {
        WEBVIEW_DRAWS.fetch_add(1, Ordering::Relaxed);
        glib::Propagation::Proceed
    });
    let wv = webview.clone();
    glib::timeout_add_seconds_local(5, move || {
        let draws = WEBVIEW_DRAWS.swap(0, Ordering::Relaxed);
        let renders = VIDEO_RENDERS.swap(0, Ordering::Relaxed);
        let Some(areas) = with_surface(slot, |s| {
            s.views.views.values().filter_map(|view| view.screen.as_ref()?.placed).collect::<Vec<_>>()
        }) else {
            // The window closed.
            return glib::ControlFlow::Break;
        };
        log::info!(
            "perf: webview draws {:.1}/s at {}x{}, video renders {:.1}/s on {:?} {:?}",
            draws as f64 / 5.0,
            wv.allocated_width(),
            wv.allocated_height(),
            renders as f64 / 5.0,
            backend(),
            areas
        );
        glib::ControlFlow::Continue
    });
}

/// Puts a surface for videos under `window`'s WebView (Linux, and only when libmpv loads). `only_subsurface`: not where
/// that would be a GL area (see `Surface`); the window is left as it is then. Safe to call from any thread: the GTK work
/// runs on the main thread.
pub fn install<R: Runtime>(window: &WebviewWindow<R>, only_subsurface: bool) {
    if ffi::libmpv().is_none() {
        log::info!("native player: libmpv is not available; no video surface");
        return;
    }
    if only_subsurface && backend() != Backend::Subsurface {
        return;
    }
    player::set_emitter(window.app_handle().clone());
    // Inline at startup (setup runs on the main thread), so the WebView is never shown outside the overlay.
    if gtk::is_initialized_main_thread() {
        return install_now(window, only_subsurface);
    }
    let w = window.clone();
    if let Err(e) = window.run_on_main_thread(move || install_now(&w, only_subsurface)) {
        log::error!("native player: could not reach the main thread: {e}");
    }
}

fn install_now<R: Runtime>(window: &WebviewWindow<R>, only_subsurface: bool) {
    let slot = owners().slot(window.label());
    let _ = MAIN_THREAD.set(std::thread::current().id());
    let vbox = match window.default_vbox() {
        Ok(v) => v,
        Err(e) => return fail(slot, format!("no window box: {e}")),
    };
    // The overlay's main child is an always-visible box that sizes it and paints what the page leaves transparent
    // (`draw_holder`): black bars beside a narrower picture on the GL area backend, the holes the subsurfaces show
    // through on the other. The GL areas, when there are any, are the lowest overlay children (`add_area`).
    let holder = gtk::Box::new(gtk::Orientation::Vertical, 0);
    holder.connect_draw(move |holder, cr| {
        draw_holder(slot, holder, cr);
        glib::Propagation::Proceed
    });
    // The window going away (closed to the tray, SideChat-only mode) takes its cores and subsurfaces with it.
    holder.connect_unrealize(move |_| release_now(slot));
    holder.connect_destroy(move |holder| {
        // Not the one a new window of the same name has by now. Dropped here, after the borrow.
        let _gone = SURFACES.with(|s| {
            let mut s = s.try_borrow_mut().ok()?;
            s.get(&slot).is_some_and(|s| s.holder == *holder).then(|| s.remove(&slot))
        });
    });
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
    let surface = Surface {
        overlay: overlay.clone(),
        holder: holder.clone(),
        webview: None,
        only_subsurface,
        views: Views::default(),
        stacked: Vec::new(),
        active: false,
    };
    let _old = SURFACES.with(|s| s.borrow_mut().insert(slot, surface));
    if backend() == Backend::GlArea {
        add_area(slot);
    } else {
        holder.connect_realize(move |holder| on_holder_realize(slot, holder));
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
            start_draw_log(slot, &webview);
        }
        with_surface(slot, |s| {
            s.webview = Some(webview);
            apply_visibility(s);
        });
    });
    if let Err(e) = configured {
        log::warn!("native player: could not configure the WebView for the video surface: {e}");
    }
    log::info!("native player: video surface installed in '{}' under {moved} widget(s)", window.label());
}

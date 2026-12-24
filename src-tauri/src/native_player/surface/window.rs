//! Moves the window's WebView into an overlay above the videos.

use std::sync::atomic::{AtomicU64, Ordering};

use gtk::prelude::*;
use tauri::{Manager, Runtime, WebviewWindow};

use super::cores::{add_area, on_holder_realize, release_now};
use super::placement::{apply_visibility, draw_holder, opaque_bg};
use super::render::AREA_RENDERS;
use super::resize::attach_borderless_resize;
use super::state::{fail, with_surface, Surface, MAIN_THREAD, SURFACE};
use super::views::Views;
use crate::native_player::backend::{backend, Backend};
use crate::native_player::{ffi, player};

/// Draws of the WebView widget since the last perf log line (`SIDEKICK_PERF_LOG`).
static WEBVIEW_DRAWS: AtomicU64 = AtomicU64::new(0);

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

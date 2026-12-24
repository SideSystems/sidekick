//! The native video on its own Wayland subsurface below the main window (KDE Plasma Wayland; see
//! `native_player::backend`). GTK never composites these frames: a render thread draws mpv with its own EGL context,
//! and the compositor blends the subsurface under the window, which is transparent only over the player. Each core has a
//! subsurface and a render thread of its own, under the ID of its player ([`SPARE`](super::players::SPARE) without one).

pub mod geometry;
pub mod render_loop;

#[cfg(target_os = "linux")]
mod egl;
#[cfg(target_os = "linux")]
mod wayland;

#[cfg(target_os = "linux")]
pub use imp::{active, hand_over, place, prepare, prepared, presented, restack, start_render, stop, stop_all};

#[cfg(target_os = "linux")]
mod imp {
    use std::cell::RefCell;
    use std::collections::BTreeMap;
    use std::rc::Rc;
    use std::sync::Arc;
    use std::thread::JoinHandle;
    use std::time::Duration;

    use super::egl::EglRenderer;
    use super::geometry::{window_position, Geometry};
    use super::render_loop::{run_loop, Shared};
    use super::wayland::Objects;
    use crate::native_player::mpv::MpvSession;
    use crate::native_player::players::PlayerId;
    use crate::native_player::surface::rect::AreaBox;

    /// How long `start_render` waits for the render thread to have a render context.
    const START_TIMEOUT: Duration = Duration::from_secs(5);

    struct Handle {
        objects: Objects,
        shared: Arc<Shared>,
        thread: Option<JoinHandle<()>>,
    }

    /// The window and the subsurfaces under it.
    struct Window {
        toplevel: gtk::Window,
        handlers: Vec<glib::SignalHandlerId>,
        handles: BTreeMap<PlayerId, Handle>,
    }

    thread_local! {
        /// Main thread only.
        static WINDOW: RefCell<Option<Window>> = const { RefCell::new(None) };
    }

    /// Whether the window's videos are on subsurfaces now.
    pub fn active() -> bool {
        WINDOW.with(|w| w.try_borrow().map(|w| w.is_some()).unwrap_or(true))
    }

    /// Whether `player` has a subsurface.
    pub fn prepared(player: PlayerId) -> bool {
        with_handle(player, |_| ()).is_some()
    }

    fn with_handle<T>(player: PlayerId, f: impl FnOnce(&mut Handle) -> T) -> Option<T> {
        WINDOW.with(|w| w.try_borrow_mut().ok()?.as_mut()?.handles.get_mut(&player).map(f))
    }

    /// Creates `player`'s subsurface under `toplevel`, above the others. `on_change` runs (main thread) when the window's
    /// scale factor changes or it shows again, to send every geometry and the stacking again. Replaces any earlier window's
    /// subsurfaces.
    pub fn prepare(player: PlayerId, toplevel: &gtk::Window, on_change: impl Fn() + 'static) -> Result<(), String> {
        let same_window = WINDOW.with(|w| w.borrow().as_ref().is_some_and(|w| w.toplevel == *toplevel));
        if same_window {
            stop(player);
        } else {
            stop_all();
        }
        let handle = Handle { objects: Objects::create(toplevel)?, shared: Arc::new(Shared::default()), thread: None };
        if !same_window {
            let handlers = follow(toplevel, on_change);
            WINDOW.with(|w| {
                *w.borrow_mut() = Some(Window { toplevel: toplevel.clone(), handlers, handles: BTreeMap::new() })
            });
        }
        WINDOW.with(|w| {
            if let Some(w) = w.borrow_mut().as_mut() {
                w.handles.insert(player, handle);
            }
        });
        log::info!("native player: Wayland subsurface created under the window");
        Ok(())
    }

    /// Connects `on_change` (see `prepare`) to the window.
    fn follow(toplevel: &gtk::Window, on_change: impl Fn() + 'static) -> Vec<glib::SignalHandlerId> {
        use gtk::prelude::WidgetExt;
        let on_change = Rc::new(on_change);
        let rescaled = on_change.clone();
        let scale_handler = toplevel.connect_scale_factor_notify(move |_| rescaled());
        // Shown again after the tray: GTK made a new wl_surface for the window; once it has, move under it and
        // send the geometry again (the position must be set anew).
        let map_handler = toplevel.connect_map(move |window| {
            let window = window.clone();
            let on_change = on_change.clone();
            glib::idle_add_local_once(move || {
                WINDOW.with(|w| {
                    let Ok(mut w) = w.try_borrow_mut() else { return };
                    for handle in w.iter_mut().flat_map(|w| w.handles.values_mut()) {
                        if let Err(e) = handle.objects.reparent(&window) {
                            log::warn!("native player: could not move the video subsurface: {e}");
                        }
                    }
                });
                on_change();
            });
        });
        vec![scale_handler, map_handler]
    }

    /// Starts the render thread that draws `session` on `player`'s subsurface; returns once it has its render context, or
    /// the reason it has none (the thread then ends by itself). `on_exit` runs on the render thread when it stops after a good start: `Ok`
    /// when asked to (`stop`), `Err` when drawing kept failing. Main thread.
    pub fn start_render(
        player: PlayerId,
        session: Arc<MpvSession>,
        on_exit: impl FnOnce(Result<(), String>) + Send + 'static,
        on_presented: impl Fn((i32, i32)) + Send + 'static,
    ) -> Result<(), String> {
        let (display, surface, shared) = with_handle(player, |h| {
            if h.thread.is_some() {
                return Err("the render thread is already running".to_string());
            }
            Ok((h.objects.display as usize, h.objects.surface.clone(), h.shared.clone()))
        })
        .ok_or("no subsurface")??;
        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
        let thread_shared = shared.clone();
        let thread = std::thread::Builder::new()
            .name("mpv-subsurface".into())
            .spawn(move || {
                let mut renderer =
                    match EglRenderer::new(display as *mut _, surface, session, thread_shared.clone()) {
                        Ok(r) => r,
                        Err(e) => {
                            let _ = tx.send(Err(e));
                            return;
                        }
                    };
                if tx.send(Ok(())).is_err() {
                    // `start_render` gave up waiting: it reported a failure already.
                    return;
                }
                log::info!("native player: subsurface render thread up");
                let result = run_loop(&thread_shared, &mut renderer, &on_presented);
                drop(renderer);
                log::info!("native player: subsurface render thread stopped");
                on_exit(result);
            })
            .map_err(|e| format!("render thread: {e}"))?;
        match rx.recv_timeout(START_TIMEOUT) {
            Ok(Ok(())) => {
                with_handle(player, |h| h.thread = Some(thread));
                Ok(())
            }
            Ok(Err(e)) => {
                let _ = thread.join();
                Err(e)
            }
            Err(_) => {
                shared.quit();
                // Still setting up on our surface: `stop` must join it before the surface goes.
                with_handle(player, |h| h.thread = Some(thread));
                Err("the render thread did not start in time".into())
            }
        }
    }

    /// Puts `player`'s video at `b` (logical px of the WebView, `None`: nothing shows) with the WebView at `webview_offset`
    /// in the window, and hands `g` to the render thread. Main thread; the position applies on GTK's next commit.
    pub fn place(player: PlayerId, b: Option<AreaBox>, webview_offset: (i32, i32), g: Geometry) {
        with_handle(player, |h| {
            if let Some(b) = b {
                h.objects.set_position(window_position(webview_offset, &b));
            }
            h.shared.set_geometry(g);
        });
    }

    /// Stacks the subsurfaces of `order`, bottom first, under the window. Main thread; applies on GTK's next commit.
    pub fn restack(order: &[PlayerId]) {
        WINDOW.with(|w| {
            let Ok(w) = w.try_borrow() else { return };
            let Some(w) = w.as_ref() else { return };
            // Each lands directly under the window, so the last one is on top.
            for handle in order.iter().filter_map(|player| w.handles.get(player)) {
                if let Err(e) = handle.objects.place_below_window(&w.toplevel) {
                    log::warn!("native player: could not stack the video subsurface: {e}");
                }
            }
        });
    }

    /// The core drawn for `from` is `to`'s now: its subsurface and render thread go along.
    pub fn hand_over(from: PlayerId, to: PlayerId) {
        WINDOW.with(|w| {
            if let Some(w) = w.borrow_mut().as_mut() {
                if let Some(handle) = w.handles.remove(&from) {
                    w.handles.insert(to, handle);
                }
            }
        });
    }

    /// The buffer size (device px) `player`'s subsurface last presented; `(0, 0)` without one.
    pub fn presented(player: PlayerId) -> (i32, i32) {
        with_handle(player, |h| h.shared.presented()).unwrap_or((0, 0))
    }

    /// Stops `player`'s render thread (it frees its render context while the core is alive) and destroys the subsurface.
    /// Main thread; any number of times.
    pub fn stop(player: PlayerId) {
        if let Some(handle) = WINDOW.with(|w| w.borrow_mut().as_mut().and_then(|w| w.handles.remove(&player))) {
            destroy(handle);
        }
    }

    /// `stop` for every subsurface, and lets go of the window. Main thread; any number of times.
    pub fn stop_all() {
        use gtk::prelude::ObjectExt;
        let Some(w) = WINDOW.with(|w| w.borrow_mut().take()) else { return };
        for id in w.handlers {
            w.toplevel.disconnect(id);
        }
        w.handles.into_values().for_each(destroy);
    }

    fn destroy(mut handle: Handle) {
        handle.shared.quit();
        if let Some(t) = handle.thread.take() {
            let _ = t.join();
        }
        handle.objects.destroy();
        log::info!("native player: Wayland subsurface destroyed");
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    /// GTK3 on Wayland destroys the toplevel's `wl_surface` when the window hides (to the tray) and makes a new one
    /// when it shows; the subsurface must move to the new one.
    #[test]
    fn subsurface_follows_the_window_shown_again_source_scan() {
        let source = include_str!("mod.rs");
        let body = |signature| source.split(signature).nth(1).unwrap().split("\n    }\n").next().unwrap();
        assert!(body("pub fn prepare(").contains("follow(toplevel"), "prepare follows the window");
        assert!(body("fn follow(").contains("connect_map("), "also when it is mapped again");
        assert!(source.contains("objects.reparent("), "a new parent surface gets a new wl_subsurface");
    }

    /// After a start timeout the thread may still be using the surface: `stop` must join it before destroying.
    #[test]
    fn start_timeout_keeps_the_thread_to_join_source_scan() {
        let source = include_str!("mod.rs");
        let timeout = source.split("Err(_) => {").nth(1).unwrap().split("\n            }").next().unwrap();
        assert!(timeout.contains("h.thread = Some(thread)"), "the timed-out thread is kept so stop() joins it");
    }
}

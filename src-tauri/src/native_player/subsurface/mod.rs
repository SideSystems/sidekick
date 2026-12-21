//! The native video on its own Wayland subsurface below the main window (KDE Plasma Wayland; see
//! `native_player::backend`). GTK never composites these frames: a render thread draws mpv with its own EGL context,
//! and the compositor blends the subsurface under the window, which is transparent only over the player.

pub mod geometry;
pub mod render_loop;

#[cfg(target_os = "linux")]
mod egl;
#[cfg(target_os = "linux")]
mod wayland;

#[cfg(target_os = "linux")]
pub use imp::{active, place, prepare, presented, start_render, stop};

#[cfg(target_os = "linux")]
mod imp {
    use std::cell::RefCell;
    use std::sync::Arc;
    use std::thread::JoinHandle;
    use std::time::Duration;

    use super::egl::EglRenderer;
    use super::geometry::{window_position, Geometry};
    use super::render_loop::{run_loop, Shared};
    use super::wayland::Objects;
    use crate::native_player::mpv::MpvSession;
    use crate::native_player::surface::AreaBox;

    /// How long `start_render` waits for the render thread to have a render context.
    const START_TIMEOUT: Duration = Duration::from_secs(5);

    struct Handle {
        objects: Objects,
        shared: Arc<Shared>,
        thread: Option<JoinHandle<()>>,
        toplevel: gtk::Window,
        handlers: Vec<glib::SignalHandlerId>,
    }

    thread_local! {
        /// Main thread only: the window's subsurface.
        static HANDLE: RefCell<Option<Handle>> = const { RefCell::new(None) };
    }

    /// Whether the window has a subsurface now.
    pub fn active() -> bool {
        HANDLE.with(|h| h.try_borrow().map(|h| h.is_some()).unwrap_or(true))
    }

    /// Creates the subsurface under `toplevel`. `on_scale` runs (main thread) when the window's scale factor changes, to
    /// send the geometry again at the new scale. Replaces any earlier window's subsurface.
    pub fn prepare(toplevel: &gtk::Window, on_scale: impl Fn() + 'static) -> Result<(), String> {
        use gtk::prelude::WidgetExt;
        stop();
        let objects = Objects::create(toplevel)?;
        let on_scale = std::rc::Rc::new(on_scale);
        let replace = on_scale.clone();
        let scale_handler = toplevel.connect_scale_factor_notify(move |_| replace());
        // Shown again after the tray: GTK made a new wl_surface for the window; once it has, move under it and
        // send the geometry again (the position must be set anew).
        let map_handler = toplevel.connect_map(move |window| {
            let window = window.clone();
            let on_scale = on_scale.clone();
            glib::idle_add_local_once(move || {
                let moved = HANDLE.with(|h| {
                    let Ok(mut h) = h.try_borrow_mut() else { return Ok(()) };
                    match h.as_mut() {
                        Some(h) => h.objects.reparent(&window),
                        None => Ok(()),
                    }
                });
                match moved {
                    Ok(()) => on_scale(),
                    Err(e) => log::warn!("native player: could not move the video subsurface: {e}"),
                }
            });
        });
        HANDLE.with(|h| {
            *h.borrow_mut() = Some(Handle {
                objects,
                shared: Arc::new(Shared::default()),
                thread: None,
                toplevel: toplevel.clone(),
                handlers: vec![scale_handler, map_handler],
            })
        });
        log::info!("native player: Wayland subsurface created under the window");
        Ok(())
    }

    /// Starts the render thread for `session`; returns once it has its render context, or the reason it has none
    /// (the thread then ends by itself). `on_exit` runs on the render thread when it stops after a good start: `Ok`
    /// when asked to (`stop`), `Err` when drawing kept failing. Main thread.
    pub fn start_render(
        session: Arc<MpvSession>,
        on_exit: impl FnOnce(Result<(), String>) + Send + 'static,
        on_presented: impl Fn((i32, i32)) + Send + 'static,
    ) -> Result<(), String> {
        let (display, surface, shared) = HANDLE.with(|h| {
            let h = h.borrow();
            let h = h.as_ref().ok_or("no subsurface")?;
            if h.thread.is_some() {
                return Err("the render thread is already running".to_string());
            }
            Ok((h.objects.display as usize, h.objects.surface.clone(), h.shared.clone()))
        })?;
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
                HANDLE.with(|h| {
                    if let Some(h) = h.borrow_mut().as_mut() {
                        h.thread = Some(thread);
                    }
                });
                Ok(())
            }
            Ok(Err(e)) => {
                let _ = thread.join();
                Err(e)
            }
            Err(_) => {
                shared.quit();
                // Still setting up on our surface: `stop` must join it before the surface goes.
                HANDLE.with(|h| {
                    if let Some(h) = h.borrow_mut().as_mut() {
                        h.thread = Some(thread);
                    }
                });
                Err("the render thread did not start in time".into())
            }
        }
    }

    /// Puts the video at `b` (logical px of the WebView, `None`: nothing shows) with the WebView at `webview_offset`
    /// in the window, and hands `g` to the render thread. Main thread; the position applies on GTK's next commit.
    pub fn place(b: Option<AreaBox>, webview_offset: (i32, i32), g: Geometry) {
        HANDLE.with(|h| {
            let Ok(mut h) = h.try_borrow_mut() else { return };
            let Some(h) = h.as_mut() else { return };
            if let Some(b) = b {
                h.objects.set_position(window_position(webview_offset, &b));
            }
            h.shared.set_geometry(g);
        });
    }

    /// The buffer size (device px) the subsurface last presented; `(0, 0)` without one.
    pub fn presented() -> (i32, i32) {
        HANDLE.with(|h| h.try_borrow().ok().and_then(|h| h.as_ref().map(|h| h.shared.presented())).unwrap_or((0, 0)))
    }

    /// Stops the render thread (it frees its render context while the core is alive) and destroys the subsurface.
    /// Main thread; any number of times.
    pub fn stop() {
        use gtk::prelude::ObjectExt;
        let Some(mut h) = HANDLE.with(|h| h.borrow_mut().take()) else { return };
        h.shared.quit();
        if let Some(t) = h.thread.take() {
            let _ = t.join();
        }
        for id in h.handlers.drain(..) {
            h.toplevel.disconnect(id);
        }
        h.objects.destroy();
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
        let prepare = source.split("pub fn prepare(").nth(1).unwrap().split("\n    }\n").next().unwrap();
        assert!(prepare.contains("connect_map("), "prepare follows the window being mapped again");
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

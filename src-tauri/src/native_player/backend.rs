//! Which way the native video reaches the screen on Linux: its own Wayland subsurface under the window (KDE Plasma
//! Wayland by default, see `docs/superpowers/specs/2026-12-18-wayland-video-subsurface-design.md`), or the GtkGLArea
//! GTK composites. The choice is made once and can only fall from `Subsurface` to `GlArea` (`fall_back`).

#![cfg_attr(not(target_os = "linux"), allow(dead_code))]

/// How the video reaches the screen.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Backend {
    /// mpv draws on its own thread into a Wayland subsurface below the window; the compositor blends it.
    Subsurface,
    /// mpv draws into a GtkGLArea under the WebView; GTK composites it.
    GlArea,
}

/// The enable rule: on Wayland only; `SIDEKICK_SUBSURFACE` `1`/`0` decides when set to either, else KDE Plasma
/// (`XDG_CURRENT_DESKTOP` lists `KDE`) is on and every other desktop off.
pub fn subsurface_enabled(wayland: bool, desktop: Option<&str>, env: Option<&str>) -> bool {
    if !wayland {
        return false;
    }
    match env {
        Some("1") => true,
        Some("0") => false,
        _ => desktop.is_some_and(|d| d.split(':').any(|name| name.eq_ignore_ascii_case("kde"))),
    }
}

/// Whether the process talks to a Wayland compositor, from the environment (GDK's own pick when GDK can't be asked):
/// a `WAYLAND_DISPLAY`, and `GDK_BACKEND` unset or listing `wayland` first.
pub fn wayland_from_env(wayland_display: Option<&str>, gdk_backend: Option<&str>) -> bool {
    wayland_display.is_some_and(|d| !d.is_empty())
        && gdk_backend.map_or(true, |b| b.split(',').next().is_some_and(|first| matches!(first.trim(), "wayland" | "*")))
}

/// The backend for an enable rule and whether this process has fallen back.
pub fn backend_from(enabled: bool, fallen: bool) -> Backend {
    if enabled && !fallen {
        Backend::Subsurface
    } else {
        Backend::GlArea
    }
}

/// Whether several players may play beside each other. GTK draws every GL area on its one thread, which drops frames with
/// four of them.
pub fn shows_many(backend: Backend) -> bool {
    backend == Backend::Subsurface
}

#[cfg(target_os = "linux")]
mod imp {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::OnceLock;

    use super::{backend_from, subsurface_enabled, Backend};

    static ENABLED: OnceLock<bool> = OnceLock::new();
    static FALLEN: AtomicBool = AtomicBool::new(false);

    fn is_wayland() -> bool {
        use glib::translate::ToGlibPtr;
        let Some(display) = gtk::gdk::Display::default() else { return false };
        let ptr: *mut gtk::gdk::ffi::GdkDisplay = display.to_glib_none().0;
        // SAFETY: a live GdkDisplay; a plain GType check.
        unsafe {
            let ty = gdk_wayland_sys::gdk_wayland_display_get_type();
            glib::gobject_ffi::g_type_check_instance_is_a(ptr.cast(), ty) != glib::ffi::GFALSE
        }
    }

    fn enabled() -> bool {
        *ENABLED.get_or_init(|| {
            let desktop = std::env::var("XDG_CURRENT_DESKTOP").ok();
            let env = std::env::var("SIDEKICK_SUBSURFACE").ok();
            // GDK can only be asked on the main thread; `setup` decides there, this is the fallback.
            let wayland = if gtk::is_initialized_main_thread() {
                is_wayland()
            } else {
                let display = std::env::var("WAYLAND_DISPLAY").ok();
                let gdk_backend = std::env::var("GDK_BACKEND").ok();
                super::wayland_from_env(display.as_deref(), gdk_backend.as_deref())
            };
            let on = subsurface_enabled(wayland, desktop.as_deref(), env.as_deref());
            log::info!("native player: video on {}", if on { "a Wayland subsurface" } else { "the GL area" });
            on
        })
    }

    /// This process's backend. Decided on the first call (in `setup`, on the main thread, where GDK can be asked).
    pub fn backend() -> Backend {
        backend_from(enabled(), FALLEN.load(Ordering::SeqCst))
    }

    /// Switches this process to the GL area for good. Logs once.
    pub fn fall_back(reason: &str) {
        if !FALLEN.swap(true, Ordering::SeqCst) {
            log::warn!("native player: falling back to the GL area: {reason}");
        }
    }

    /// Whether the windows with players must be transparent: the enable rule, whatever happened since. Main thread.
    pub fn wants_transparent_window() -> bool {
        enabled()
    }
}

#[cfg(target_os = "linux")]
pub use imp::{backend, fall_back, wants_transparent_window};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn subsurface_is_on_for_plasma_wayland_only() {
        assert!(subsurface_enabled(true, Some("KDE"), None));
        assert!(subsurface_enabled(true, Some("ubuntu:kde"), None));
        assert!(!subsurface_enabled(true, Some("GNOME"), None));
        assert!(!subsurface_enabled(true, None, None));
        assert!(!subsurface_enabled(false, Some("KDE"), None));
    }

    #[test]
    fn env_overrides_the_desktop_on_wayland() {
        assert!(subsurface_enabled(true, Some("GNOME"), Some("1")));
        assert!(!subsurface_enabled(true, Some("KDE"), Some("0")));
        assert!(!subsurface_enabled(false, Some("KDE"), Some("1")));
        assert!(subsurface_enabled(true, Some("KDE"), Some("yes")));
    }

    #[test]
    fn wayland_is_read_from_the_env_off_the_main_thread() {
        assert!(wayland_from_env(Some("wayland-0"), None));
        assert!(wayland_from_env(Some("wayland-0"), Some("wayland,x11")));
        assert!(!wayland_from_env(Some("wayland-0"), Some("x11")));
        assert!(!wayland_from_env(Some(""), None));
        assert!(!wayland_from_env(None, None));
    }

    /// The first main window can be built off the main thread (SideChat-only start), where GDK panics.
    #[test]
    fn backend_is_decided_in_setup_on_the_main_thread() {
        let lib = include_str!("../lib.rs");
        let setup = lib.split(".setup(|app| {").nth(1).unwrap();
        let setup = &setup[..setup.find("\n        })").unwrap()];
        assert!(setup.contains("native_player::backend::wants_transparent_window()"));
    }

    /// Four 1080p60 pictures: the GL area drops 1.4 % of the frames, the subsurfaces none (measured 2026-12-24).
    #[test]
    fn only_subsurfaces_show_many_players() {
        assert!(shows_many(Backend::Subsurface));
        assert!(!shows_many(Backend::GlArea));
    }

    #[test]
    fn fall_back_is_one_way() {
        assert_eq!(backend_from(true, false), Backend::Subsurface);
        assert_eq!(backend_from(true, true), Backend::GlArea);
        assert_eq!(backend_from(false, false), Backend::GlArea);
        assert_eq!(backend_from(false, true), Backend::GlArea);
    }
}

//! Keeps windows sized sensibly and prevents Wayland DPI doubling.
//!
//! `tauri-plugin-window-state` saves sizes in physical pixels and restores them as `PhysicalSize` inside
//! `on_window_ready` while the window is being built. On Wayland GTK does not know the window's output scale yet (it
//! learns it asynchronously on `wl_surface.enter`), so `tao` converts `PhysicalSize` with scale 1: at scale 2 (GNOME
//! draws GTK3 apps at scale 2 even at 120 % fractional scaling) a 1360×820 logical window saved as 2720×1640 comes back
//! as 2720×1640 logical, then 5440×3280 physical — doubling every start until the window spans every monitor and Mesa
//! crashes making `GtkGLArea` current.
//!
//! Fix: [`plugin`] selects the backend once at startup:
//! - On Windows, macOS, and X11 (`GDK_BACKEND=x11`), `tauri-plugin-window-state` runs as usual (minus `DECORATIONS`).
//! - On Wayland, our own plugin owns the same `.window-state.json` file:
//!   - Saves and restores `width`/`height` in **GTK logical pixels** (tagged with `"logical": true`) via
//!     `set_size(LogicalSize)` and GTK's `size-allocate` + `gtk_window.size()`, which is independent of `scale_factor`,
//!     excludes CSD drop shadows (no drift on decorated windows like SideChat), and ignores
//!     maximized/fullscreen/minimized/withdrawn/tiled states.
//!   - Saves and restores `maximized`, `fullscreen`, and `visible` (Wayland `xdg-shell` has no client-side window
//!     positioning, so `x`/`y` stay 0 for schema compatibility with `tauri-plugin-window-state`).
//!   - Legacy entries without `"logical": true` (from older builds or X11) keep `maximized`/`fullscreen`/`visible` while
//!     dropping their physical/potentially-doubled `width`/`height`, so broken installations recover automatically.
//!   - Restored logical sizes are clamped to connected monitors' logical geometries if they exceed every monitor.

use std::collections::{BTreeMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder as PluginBuilder, TauriPlugin};
use tauri::{LogicalSize, Manager, PhysicalSize, RunEvent, Runtime, WebviewWindow, Window, WindowEvent};
use tauri_plugin_window_state::{DEFAULT_FILENAME, StateFlags};

/// How far past a monitor a window may reach before it counts as spanning others: room for client-side shadows and
/// rounding between logical and physical pixels.
const SLACK: u32 = 64;

/// A saved window content size in logical pixels.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SavedSize {
    pub width: u32,
    pub height: u32,
}

fn default_true() -> bool {
    true
}

/// Per-window entry stored in `.window-state.json` on Wayland.
///
/// Keeps the same keys as `tauri-plugin-window-state` (`x`, `y`, `prev_x`, `prev_y`, `decorated`) so switching between
/// Wayland and `GDK_BACKEND=x11` remains readable both ways, plus `logical: true` to distinguish logical pixel sizes
/// from legacy/X11 physical pixel sizes.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct WaylandWindowState {
    #[serde(default)]
    pub width: u32,
    #[serde(default)]
    pub height: u32,
    #[serde(default)]
    pub x: i32,
    #[serde(default)]
    pub y: i32,
    #[serde(default)]
    pub prev_x: i32,
    #[serde(default)]
    pub prev_y: i32,
    #[serde(default)]
    pub maximized: bool,
    #[serde(default = "default_true")]
    pub visible: bool,
    #[serde(default = "default_true")]
    pub decorated: bool,
    #[serde(default)]
    pub fullscreen: bool,
    /// True only when `width`/`height` were recorded in GTK logical pixels.
    #[serde(default)]
    pub logical: bool,
}

impl Default for WaylandWindowState {
    fn default() -> Self {
        Self {
            width: 0,
            height: 0,
            x: 0,
            y: 0,
            prev_x: 0,
            prev_y: 0,
            maximized: false,
            visible: true,
            decorated: true,
            fullscreen: false,
            logical: false,
        }
    }
}

impl WaylandWindowState {
    /// Returns the saved logical size when valid and tagged as logical pixels.
    pub fn logical_size(&self) -> Option<SavedSize> {
        if self.logical && self.width > 0 && self.height > 0 {
            Some(SavedSize { width: self.width, height: self.height })
        } else {
            None
        }
    }
}

/// Flags passed to `tauri-plugin-window-state` on non-Wayland platforms. Never `DECORATIONS`: frameless windows draw
/// their own title bar and an older saved flag would bring the system frame back.
pub fn non_wayland_state_flags() -> StateFlags {
    StateFlags::all() & !StateFlags::DECORATIONS
}

/// Whether GTK will draw on Wayland: a Wayland session, unless `GDK_BACKEND` asks for X11 (XWayland).
pub fn wayland_session(wayland_display: Option<&str>, gdk_backend: Option<&str>) -> bool {
    let wayland = wayland_display.is_some_and(|d| !d.is_empty());
    let x11_first = gdk_backend.is_some_and(|b| b.trim_start().starts_with("x11"));
    cfg!(target_os = "linux") && wayland && !x11_first
}

/// Checks the current process environment via [`wayland_session`].
pub fn is_wayland_session() -> bool {
    wayland_session(
        std::env::var("WAYLAND_DISPLAY").ok().as_deref(),
        std::env::var("GDK_BACKEND").ok().as_deref(),
    )
}

/// Whether `window` (physical pixels) is larger than `monitor` (physical pixels) in either direction.
pub fn oversized(window: PhysicalSize<u32>, monitor: PhysicalSize<u32>) -> bool {
    window.width > monitor.width.saturating_add(SLACK) || window.height > monitor.height.saturating_add(SLACK)
}

/// Validates `saved` against `monitors` (logical pixels, primary/current monitor first).
///
/// Keeps `saved` unchanged if it fits within any connected monitor (with `SLACK`); otherwise clamps it to the first
/// monitor's logical bounds. Returns `None` if `saved` has a zero dimension.
pub fn clamp_to_monitors(saved: SavedSize, monitors: &[LogicalSize<u32>]) -> Option<SavedSize> {
    if saved.width == 0 || saved.height == 0 {
        return None;
    }
    if monitors.is_empty() {
        return Some(saved);
    }
    let fits_any = monitors.iter().any(|m| {
        m.width > 0
            && m.height > 0
            && saved.width <= m.width.saturating_add(SLACK)
            && saved.height <= m.height.saturating_add(SLACK)
    });
    if fits_any {
        return Some(saved);
    }
    let target = monitors.iter().find(|m| m.width > 0 && m.height > 0)?;
    Some(SavedSize {
        width: saved.width.min(target.width),
        height: saved.height.min(target.height),
    })
}

/// Whether a window in the given state should update its saved floating size.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn should_record_state(maximized: bool, fullscreen: bool, minimized: bool, withdrawn: bool, tiled: bool) -> bool {
    !(maximized || fullscreen || minimized || withdrawn || tiled)
}

#[cfg(target_os = "linux")]
fn should_record_gtk_state(maximized: bool, state: gtk::gdk::WindowState) -> bool {
    use gtk::gdk::WindowState;
    let tiled_mask = WindowState::TILED
        | WindowState::TOP_TILED
        | WindowState::RIGHT_TILED
        | WindowState::BOTTOM_TILED
        | WindowState::LEFT_TILED;
    should_record_state(
        maximized || state.contains(WindowState::MAXIMIZED),
        state.contains(WindowState::FULLSCREEN),
        state.contains(WindowState::ICONIFIED),
        state.contains(WindowState::WITHDRAWN),
        state.intersects(tiled_mask),
    )
}

/// In-memory cache and JSON persistence for `.window-state.json` on Wayland.
#[derive(Default)]
pub struct WaylandStateStore {
    states: BTreeMap<String, WaylandWindowState>,
    dirty: bool,
}

impl WaylandStateStore {
    /// Loads saved window states from `path`.
    ///
    /// Legacy entries without `logical: true` (physical sizes from older builds or X11) keep their
    /// `maximized`/`fullscreen`/`visible` flags while discarding `width`/`height` so doubled sizes are never restored.
    pub fn load(path: &Path) -> Self {
        let content = match std::fs::read_to_string(path) {
            Ok(c) => c,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Self::default(),
            Err(e) => {
                log::warn!("window: could not read {}: {e}", path.display());
                return Self::default();
            }
        };
        match serde_json::from_str::<BTreeMap<String, WaylandWindowState>>(&content) {
            Ok(mut states) => {
                let mut dirty = false;
                for (label, state) in &mut states {
                    if !state.logical && (state.width > 0 || state.height > 0) {
                        log::info!(
                            "window: discarding legacy physical size {}x{} for '{}' on Wayland",
                            state.width,
                            state.height,
                            label
                        );
                        state.width = 0;
                        state.height = 0;
                        dirty = true;
                    }
                }
                Self { states, dirty }
            }
            Err(e) => {
                log::warn!("window: ignoring corrupt {}: {e}", path.display());
                Self::default()
            }
        }
    }

    pub fn get(&self, label: &str) -> Option<&WaylandWindowState> {
        self.states.get(label)
    }

    /// Records a new logical floating size for `label`. Returns `true` if the stored entry changed.
    pub fn record_size(&mut self, label: &str, width: i32, height: i32) -> bool {
        if width <= 0 || height <= 0 {
            return false;
        }
        let width = width as u32;
        let height = height as u32;
        let entry = self.states.entry(label.to_string()).or_default();
        if entry.logical && entry.width == width && entry.height == height {
            return false;
        }
        entry.width = width;
        entry.height = height;
        entry.logical = true;
        self.dirty = true;
        true
    }

    /// Updates `maximized` for `label`. Returns `true` if the stored value changed.
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    pub fn set_maximized(&mut self, label: &str, maximized: bool) -> bool {
        let entry = self.states.entry(label.to_string()).or_default();
        if entry.maximized == maximized {
            return false;
        }
        entry.maximized = maximized;
        self.dirty = true;
        true
    }

    /// Updates `fullscreen` for `label`. Returns `true` if the stored value changed.
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    pub fn set_fullscreen(&mut self, label: &str, fullscreen: bool) -> bool {
        let entry = self.states.entry(label.to_string()).or_default();
        if entry.fullscreen == fullscreen {
            return false;
        }
        entry.fullscreen = fullscreen;
        self.dirty = true;
        true
    }

    /// Writes the state map to `path` if anything changed since the last load/save.
    pub fn save_if_dirty(&mut self, path: &Path) -> std::io::Result<()> {
        if !self.dirty {
            return Ok(());
        }
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let bytes = serde_json::to_vec_pretty(&self.states).map_err(std::io::Error::other)?;
        let tmp = path.with_extension("json.tmp");
        if std::fs::write(&tmp, &bytes).is_ok() && std::fs::rename(&tmp, path).is_ok() {
            self.dirty = false;
            return Ok(());
        }
        let _ = std::fs::remove_file(&tmp);
        std::fs::write(path, &bytes)?;
        self.dirty = false;
        Ok(())
    }
}

struct ManagedWaylandState {
    store: Arc<Mutex<WaylandStateStore>>,
    path: Option<PathBuf>,
}

fn flush_store(store: &Mutex<WaylandStateStore>, path: Option<&Path>) {
    let Some(path) = path else {
        return;
    };
    if let Ok(mut guard) = store.lock() {
        if let Err(e) = guard.save_if_dirty(path) {
            log::warn!("window: could not save {}: {e}", path.display());
        }
    }
}

/// Gathers connected monitors' logical geometries (primary monitor first), thread-safely via Tauri's monitor API.
fn logical_monitors<R: Runtime>(window: &Window<R>) -> Vec<LogicalSize<u32>> {
    let mut result = Vec::new();
    let to_logical = |m: &tauri::Monitor| -> LogicalSize<u32> {
        let scale = m.scale_factor();
        if scale > 0.0 {
            m.size().to_logical::<u32>(scale)
        } else {
            LogicalSize::new(m.size().width, m.size().height)
        }
    };
    if let Ok(Some(primary)) = window.primary_monitor() {
        result.push(to_logical(&primary));
    }
    if let Ok(monitors) = window.available_monitors() {
        for m in monitors {
            let size = to_logical(&m);
            if !result.contains(&size) {
                result.push(size);
            }
        }
    }
    result
}

#[cfg(target_os = "linux")]
fn attach_wayland_trackers<R: Runtime>(
    window: &Window<R>,
    label: String,
    store: Arc<Mutex<WaylandStateStore>>,
    restored: Option<SavedSize>,
) {
    use gtk::prelude::*;

    let connect = move |win: &Window<R>, apply_directly: bool| {
        let gtk_win = match win.gtk_window() {
            Ok(w) => w,
            Err(e) => {
                log::warn!("window: could not access GTK window for '{label}': {e}");
                return;
            }
        };
        let is_max = gtk_win.is_maximized()
            || gtk_win
                .window()
                .is_some_and(|w| w.state().contains(gtk::gdk::WindowState::MAXIMIZED));
        if apply_directly || !is_max {
            if let Some(size) = restored {
                gtk_win.set_default_size(size.width as i32, size.height as i32);
                gtk_win.resize(size.width as i32, size.height as i32);
            }
        }

        let size_store = store.clone();
        let size_label = label.clone();
        gtk_win.connect_size_allocate(move |w, _| {
            let Some(gdk_win) = w.window() else {
                return;
            };
            if !w.is_mapped() || !should_record_gtk_state(w.is_maximized(), gdk_win.state()) {
                return;
            }
            let (width, height) = w.size();
            if let Ok(mut guard) = size_store.lock() {
                guard.record_size(&size_label, width, height);
            }
        });

        gtk_win.connect_window_state_event(move |_, event| {
            let state = event.new_window_state();
            if state.contains(gtk::gdk::WindowState::WITHDRAWN) {
                return glib::Propagation::Proceed;
            }
            let changed = event.changed_mask();
            if let Ok(mut guard) = store.lock() {
                if changed.contains(gtk::gdk::WindowState::MAXIMIZED) {
                    guard.set_maximized(&label, state.contains(gtk::gdk::WindowState::MAXIMIZED));
                }
                if changed.contains(gtk::gdk::WindowState::FULLSCREEN) {
                    guard.set_fullscreen(&label, state.contains(gtk::gdk::WindowState::FULLSCREEN));
                }
            }
            glib::Propagation::Proceed
        });
    };

    if gtk::is_initialized_main_thread() {
        connect(window, true);
    } else {
        let win = window.clone();
        if let Err(e) = window.run_on_main_thread(move || connect(&win, false)) {
            log::warn!("window: could not attach Wayland state tracker on main thread: {e}");
        }
    }
}

#[cfg(not(target_os = "linux"))]
fn attach_wayland_trackers<R: Runtime>(
    _window: &Window<R>,
    _label: String,
    _store: Arc<Mutex<WaylandStateStore>>,
    _restored: Option<SavedSize>,
) {
}

fn wayland_state_plugin<R: Runtime>(denylist: &[&str]) -> TauriPlugin<R> {
    let denied: HashSet<String> = denylist.iter().map(|s| (*s).to_string()).collect();

    PluginBuilder::new("window-state")
        .setup(move |app, _api| {
            let path = app.path().app_config_dir().ok().map(|dir| dir.join(DEFAULT_FILENAME));
            let store = match &path {
                Some(p) => WaylandStateStore::load(p),
                None => WaylandStateStore::default(),
            };
            app.manage(ManagedWaylandState { store: Arc::new(Mutex::new(store)), path });
            Ok(())
        })
        .on_window_ready(move |window| {
            if denied.contains(window.label()) {
                return;
            }
            let Some(state) = window.try_state::<ManagedWaylandState>() else {
                return;
            };
            let label = window.label().to_string();
            let store = state.store.clone();
            let path = state.path.clone();

            let entry = store.lock().ok().and_then(|s| s.get(&label).cloned());
            let mut restored_size = None;
            let mut should_maximize = false;
            let mut should_fullscreen = false;
            let mut should_show = true;

            if let Some(entry) = entry {
                should_maximize = entry.maximized;
                should_fullscreen = entry.fullscreen;
                should_show = entry.visible;

                if let Some(saved) = entry.logical_size() {
                    let monitors = logical_monitors(&window);
                    if let Some(target) = clamp_to_monitors(saved, &monitors) {
                        if target != saved {
                            log::warn!(
                                "window: clamped '{}' from logical {}x{} to {}x{} to fit monitor",
                                label,
                                saved.width,
                                saved.height,
                                target.width,
                                target.height
                            );
                            if let Ok(mut guard) = store.lock() {
                                guard.record_size(&label, target.width as i32, target.height as i32);
                            }
                        }
                        log::info!("window: restored '{}' logical {}x{} (wayland)", label, target.width, target.height);
                        if let Err(e) = window.set_size(LogicalSize::new(target.width as f64, target.height as f64)) {
                            log::warn!("window: could not restore logical size for '{}': {e}", label);
                        }
                        restored_size = Some(target);
                    }
                }
            }

            attach_wayland_trackers(&window, label, store.clone(), restored_size);

            if should_maximize {
                let _ = window.maximize();
            }
            if should_fullscreen {
                let _ = window.set_fullscreen(true);
            }
            if should_show {
                let _ = window.show();
                let _ = window.set_focus();
            }

            window.on_window_event(move |event| match event {
                WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
                    flush_store(&store, path.as_deref());
                }
                _ => {}
            });
        })
        .on_event(move |app, event| {
            if let RunEvent::Exit = event {
                if let Some(state) = app.try_state::<ManagedWaylandState>() {
                    flush_store(&state.store, state.path.as_deref());
                }
            }
        })
        .build()
}

/// Returns the window-state plugin for the current platform/session.
///
/// Uses our unified logical-pixel plugin on Wayland and `tauri-plugin-window-state` everywhere else, both reading and
/// writing `.window-state.json`.
pub fn plugin<R: Runtime>(denylist: &[&str]) -> TauriPlugin<R> {
    if is_wayland_session() {
        wayland_state_plugin(denylist)
    } else {
        tauri_plugin_window_state::Builder::default()
            .with_state_flags(non_wayland_state_flags())
            .with_denylist(denylist)
            .build()
    }
}

/// Resets `window` to `default` (logical pixels, from tauri.conf.json) when the restored size is larger than the
/// monitor it is on. A maximized window is maximized again afterwards, now on one monitor.
///
/// On Wayland, logical sizes are already validated and clamped in [`plugin`], so this only logs the logical geometry
/// without comparing pre-map scale-1 physical pixels against scale-2 monitor pixels.
pub fn fit_to_monitor<R: Runtime>(window: &WebviewWindow<R>, default: LogicalSize<f64>) {
    let monitor = match window.current_monitor() {
        Ok(Some(m)) => Some(m),
        _ => window.primary_monitor().ok().flatten(),
    };
    let Some(monitor) = monitor else {
        log::warn!("window: no monitor to check the restored size against");
        return;
    };

    if is_wayland_session() {
        let mon_scale = monitor.scale_factor();
        let mon_logical = if mon_scale > 0.0 {
            monitor.size().to_logical::<u32>(mon_scale)
        } else {
            LogicalSize::new(monitor.size().width, monitor.size().height)
        };
        #[cfg(target_os = "linux")]
        let win_logical = {
            use gtk::prelude::GtkWindowExt;
            if gtk::is_initialized_main_thread() {
                window.gtk_window().ok().map(|w| w.size())
            } else {
                None
            }
        };
        #[cfg(not(target_os = "linux"))]
        let win_logical: Option<(i32, i32)> = None;
        if let Some((w, h)) = win_logical {
            log::info!(
                "window: restored logical {}x{} on a {}x{} logical monitor (monitor scale {}, wayland)",
                w,
                h,
                mon_logical.width,
                mon_logical.height,
                mon_scale
            );
        } else {
            log::info!(
                "window: restored on a {}x{} logical monitor (monitor scale {}, wayland)",
                mon_logical.width,
                mon_logical.height,
                mon_scale
            );
        }
        return;
    }

    let size = match window.inner_size() {
        Ok(size) => size,
        Err(e) => return log::warn!("window: could not read the restored size: {e}"),
    };
    let screen = *monitor.size();
    log::info!(
        "window: restored {}x{} on a {}x{} monitor (scale {})",
        size.width,
        size.height,
        screen.width,
        screen.height,
        window.scale_factor().unwrap_or(1.0)
    );
    if !oversized(size, screen) {
        return;
    }
    log::warn!(
        "window: restored size {}x{} is larger than the monitor ({}x{}); back to the default size",
        size.width,
        size.height,
        screen.width,
        screen.height
    );
    let maximized = window.is_maximized().unwrap_or(false);
    if maximized {
        let _ = window.unmaximize();
    }
    if let Err(e) = window.set_size(default) {
        log::warn!("window: could not reset the size: {e}");
    }
    let _ = window.center();
    if maximized {
        let _ = window.maximize();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn size(width: u32, height: u32) -> PhysicalSize<u32> {
        PhysicalSize { width, height }
    }

    #[test]
    fn a_window_across_three_monitors_is_oversized() {
        assert!(oversized(size(5440, 3280), size(2560, 1440)));
    }

    #[test]
    fn a_maximized_window_fits_its_monitor() {
        assert!(!oversized(size(2560, 1400), size(2560, 1440)));
        assert!(!oversized(size(2560, 1440), size(2560, 1440)));
    }

    #[test]
    fn client_side_shadows_do_not_count() {
        assert!(!oversized(size(2560 + SLACK, 1440 + SLACK), size(2560, 1440)));
    }

    #[test]
    fn non_wayland_flags_keep_size_and_position_without_decorations() {
        let flags = non_wayland_state_flags();
        assert!(flags.contains(StateFlags::SIZE));
        assert!(flags.contains(StateFlags::POSITION));
        assert!(flags.contains(StateFlags::MAXIMIZED));
        assert!(flags.contains(StateFlags::FULLSCREEN));
        assert!(flags.contains(StateFlags::VISIBLE));
        assert!(!flags.contains(StateFlags::DECORATIONS));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn detects_the_session() {
        assert!(wayland_session(Some("wayland-0"), None));
        assert!(wayland_session(Some("wayland-0"), Some("wayland,x11")));
        assert!(!wayland_session(Some("wayland-0"), Some("x11")));
        assert!(!wayland_session(Some(""), None));
        assert!(!wayland_session(None, None));
    }

    #[test]
    fn too_tall_alone_is_oversized() {
        assert!(oversized(size(1360, 3280), size(2560, 1440)));
    }

    #[test]
    fn clamp_keeps_size_that_fits_primary_monitor() {
        let monitors = [LogicalSize::new(2133, 1200)];
        let saved = SavedSize { width: 1360, height: 820 };
        assert_eq!(clamp_to_monitors(saved, &monitors), Some(saved));
    }

    #[test]
    fn clamp_keeps_size_that_fits_any_connected_monitor() {
        let monitors = [LogicalSize::new(2133, 1200), LogicalSize::new(3840, 2160)];
        let saved = SavedSize { width: 2600, height: 1500 };
        assert_eq!(clamp_to_monitors(saved, &monitors), Some(saved));
    }

    #[test]
    fn clamp_shrinks_oversized_window_to_primary_monitor() {
        let monitors = [LogicalSize::new(2133, 1200), LogicalSize::new(1920, 1080)];
        let saved = SavedSize { width: 5440, height: 3280 };
        assert_eq!(
            clamp_to_monitors(saved, &monitors),
            Some(SavedSize { width: 2133, height: 1200 })
        );
    }

    #[test]
    fn clamp_rejects_zero_dimensions_and_accepts_unknown_monitors() {
        let monitors = [LogicalSize::new(2133, 1200)];
        assert_eq!(clamp_to_monitors(SavedSize { width: 0, height: 820 }, &monitors), None);
        assert_eq!(clamp_to_monitors(SavedSize { width: 1360, height: 0 }, &monitors), None);
        let saved = SavedSize { width: 1360, height: 820 };
        assert_eq!(clamp_to_monitors(saved, &[]), Some(saved));
    }

    #[test]
    fn store_round_trips_logical_state_across_restarts() {
        let dir = std::env::temp_dir().join(format!("sidekick-win-state-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join(".window-state.json");

        let mut store = WaylandStateStore::load(&path);
        assert_eq!(store.get("main"), None);
        assert!(store.record_size("main", 1360, 820));
        assert!(store.record_size("sidechat", 420, 760));
        assert!(!store.record_size("main", 1360, 820));
        assert!(!store.record_size("main", 0, 820));
        assert!(!store.record_size("main", -10, 820));
        assert!(store.set_maximized("main", true));
        assert!(!store.set_maximized("main", true));
        assert!(store.set_fullscreen("sidechat", true));
        store.save_if_dirty(&path).unwrap();

        let reloaded = WaylandStateStore::load(&path);
        let main = reloaded.get("main").unwrap();
        assert_eq!(main.logical_size(), Some(SavedSize { width: 1360, height: 820 }));
        assert!(main.maximized);
        assert!(!main.fullscreen);
        assert!(main.visible);
        assert!(main.logical);

        let sidechat = reloaded.get("sidechat").unwrap();
        assert_eq!(sidechat.logical_size(), Some(SavedSize { width: 420, height: 760 }));
        assert!(!sidechat.maximized);
        assert!(sidechat.fullscreen);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn store_migrates_legacy_physical_state_without_restoring_oversized_dimensions() {
        let dir = std::env::temp_dir().join(format!("sidekick-win-state-legacy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(".window-state.json");
        std::fs::write(
            &path,
            r#"{
              "main": {
                "width": 5440,
                "height": 3280,
                "x": 0,
                "y": 0,
                "prev_x": 0,
                "prev_y": 0,
                "maximized": true,
                "visible": true,
                "decorated": true,
                "fullscreen": false
              }
            }"#,
        )
        .unwrap();

        let mut store = WaylandStateStore::load(&path);
        let main = store.get("main").unwrap();
        assert_eq!(main.logical_size(), None);
        assert!(main.maximized);
        assert!(main.visible);
        assert!(!main.fullscreen);

        // Cleaning the legacy doubled size marks the store dirty so exit overwrites the stale file.
        store.save_if_dirty(&path).unwrap();
        let raw = std::fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("5440"));
        assert!(!raw.contains("3280"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn store_recovers_from_corrupt_file() {
        let dir = std::env::temp_dir().join(format!("sidekick-win-state-corrupt-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(".window-state.json");
        std::fs::write(&path, b"{not valid json").unwrap();

        let store = WaylandStateStore::load(&path);
        assert_eq!(store.get("main"), None);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn only_normal_mapped_window_states_are_recorded() {
        assert!(should_record_state(false, false, false, false, false));
        assert!(!should_record_state(true, false, false, false, false));
        assert!(!should_record_state(false, true, false, false, false));
        assert!(!should_record_state(false, false, true, false, false));
        assert!(!should_record_state(false, false, false, true, false));
        assert!(!should_record_state(false, false, false, false, true));
    }
}

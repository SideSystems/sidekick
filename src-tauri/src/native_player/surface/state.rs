//! The surfaces' state, which lives on the GTK main thread, and the way there from other threads.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::ThreadId;

use gtk::prelude::*;

use super::rect::AreaBox;
use super::views::Views;
use crate::native_player::ffi;
use crate::native_player::gl::Gl;
use crate::native_player::mpv::MpvSession;
use crate::native_player::owner::ids_of;
use crate::native_player::player;
use crate::native_player::players::PlayerId;

/// The main thread's half, one window's part: the overlay and its holder, the WebView whose transparency toggles with the
/// holes, and the players' views.
pub(super) struct Surface {
    pub(super) overlay: gtk::Overlay,
    /// The overlay's main child under the WebView: black on the GL area backend; on the subsurface backend the
    /// window's background colour with the holes cleared where the subsurfaces show.
    pub(super) holder: gtk::Box,
    pub(super) webview: Option<webkit2gtk::WebView>,
    /// A window whose players play beside other windows': GL areas don't keep up with that, so it never has one.
    pub(super) only_subsurface: bool,
    pub(super) views: Views<Screen>,
    /// `views.stacking()`, as last applied.
    pub(super) stacked: Vec<PlayerId>,
    /// A view is visible, so the WebView is transparent.
    pub(super) active: bool,
}

/// An mpv core and what draws it. On the subsurface backend that is the player's subsurface and render thread (see
/// `subsurface`), and only `core` is set.
#[derive(Default)]
pub(super) struct Screen {
    pub(super) area: Option<gtk::GLArea>,
    /// Where the area is now, `None` until a rect first shows.
    pub(super) placed: Option<AreaBox>,
    pub(super) gl: Option<Gl>,
    pub(super) render: Option<*mut ffi::mpv_render_context>,
    /// mpv's update callback has a pointer to it while `render` exists.
    pub(super) redraw: Option<Arc<Redraw>>,
    /// `None` when it could not be made.
    pub(super) core: Option<Arc<MpvSession>>,
}

/// What mpv's update callback redraws.
pub(super) struct Redraw {
    /// The area's window.
    pub(super) slot: u32,
    pub(super) area: glib::SendWeakRef<gtk::GLArea>,
    /// A redraw is scheduled and not yet run, so mpv's per-frame updates don't pile up idle sources.
    pub(super) pending: AtomicBool,
}

impl Screen {
    /// Shows the area while its player's box does. An area stays visible until `on_realize` has created its GL and mpv
    /// render context, so `native_player_available()` reports true even before the first stream opens.
    pub(super) fn show(&self, visible: bool) {
        let Some(area) = self.area.as_ref() else { return };
        if visible && !area.is_visible() {
            area.show();
        } else if !visible && area.is_visible() && area.is_realized() {
            area.hide();
        }
    }
}

thread_local! {
    /// By the slot of their window (see `owner`).
    pub(super) static SURFACES: RefCell<BTreeMap<u32, Surface>> = const { RefCell::new(BTreeMap::new()) };
}

/// The slots of the windows mpv can draw in.
static READY: Mutex<BTreeSet<u32>> = Mutex::new(BTreeSet::new());
pub(super) static MAIN_THREAD: OnceLock<ThreadId> = OnceLock::new();

/// `f` on the surface of the window in `slot`; `None` when it has none. It must not realize or remove a widget: the
/// handlers borrow the surfaces too.
pub(super) fn with_surface<T>(slot: u32, f: impl FnOnce(&mut Surface) -> T) -> Option<T> {
    SURFACES.with(|s| s.borrow_mut().get_mut(&slot).map(f))
}

/// `with_surface` for a handler that may run while the surfaces are borrowed: `None` then too.
pub(super) fn try_with_surface<T>(slot: u32, f: impl FnOnce(&mut Surface) -> T) -> Option<T> {
    SURFACES.with(|s| s.try_borrow_mut().ok()?.get_mut(&slot).map(f))
}

/// The slots of the windows that have a surface.
pub(super) fn slots() -> Vec<u32> {
    SURFACES.with(|s| s.borrow().keys().copied().collect())
}

/// Whether mpv can draw in the window in `slot`: its render context was created, or is with the first player there.
pub fn render_ready(slot: u32) -> bool {
    READY.lock().unwrap_or_else(|e| e.into_inner()).contains(&slot)
}

pub(super) fn set_ready(slot: u32, ready: bool) {
    let mut all = READY.lock().unwrap_or_else(|e| e.into_inner());
    if ready {
        all.insert(slot);
    } else {
        all.remove(&slot);
    }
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

/// mpv can't draw in the window in `slot`: its players are told.
pub(super) fn fail(slot: u32, message: String) {
    log::error!("native player: {message}");
    set_ready(slot, false);
    player::emit_fatal(&ids_of(&player::open_players(), slot), &message);
}

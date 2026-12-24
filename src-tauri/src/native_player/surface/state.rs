//! The surface's state, which lives on the GTK main thread, and the way there from other threads.

use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::thread::ThreadId;

use gtk::prelude::*;

use super::rect::AreaBox;
use super::views::Views;
use crate::native_player::ffi;
use crate::native_player::gl::Gl;
use crate::native_player::mpv::MpvSession;
use crate::native_player::player;
use crate::native_player::players::PlayerId;

/// The main thread's half, the window's part: the overlay and its holder, the WebView whose transparency toggles with the
/// holes, and the players' views.
pub(super) struct Surface {
    pub(super) overlay: gtk::Overlay,
    /// The overlay's main child under the WebView: black on the GL area backend; on the subsurface backend the
    /// window's background colour with the holes cleared where the subsurfaces show.
    pub(super) holder: gtk::Box,
    pub(super) webview: Option<webkit2gtk::WebView>,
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
    pub(super) static SURFACE: RefCell<Option<Surface>> = const { RefCell::new(None) };
}

/// A render context exists.
pub(super) static READY: AtomicBool = AtomicBool::new(false);
pub(super) static MAIN_THREAD: OnceLock<ThreadId> = OnceLock::new();

/// `f` on the surface; `None` when there is none. It must not realize or remove a widget: the handlers borrow the
/// surface too.
pub(super) fn with_surface<T>(f: impl FnOnce(&mut Surface) -> T) -> Option<T> {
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

pub(super) fn fail(message: String) {
    log::error!("native player: {message}");
    READY.store(false, Ordering::SeqCst);
    player::emit_fatal(&player::open_players(), &message);
}

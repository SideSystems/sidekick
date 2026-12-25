//! Where the videos are drawn: for each player a `GtkGLArea` under the (transparent) WebView, and the rectangle the page
//! gives it.
//!
//! The window's WebView moves into a `GtkOverlay` whose lowest overlay children are the GLAreas (the main child is an empty
//! box that sizes the overlay), stacked as the page wants its players (`stacking`). An area is only as large as the visible part of the player (`area_box`) and is placed there by
//! its margins; overlay children never change the window's size, so an old placement cannot stop the window shrinking: GTK3 composites the transparent WebView over it
//! on the CPU, so per frame it costs the video's pixels, not the window's. mpv renders each frame into an offscreen
//! framebuffer the size of the player's rect; the GLArea is cleared to transparent and the frame drawn into it as a quad
//! with rounded corners (see `gl.rs`), placed in the area's own coordinates (`relative_to`). The page shows it by being
//! transparent there.
//!
//! Each player has a view (`View`): its box and, while it is open, a screen (`Screen`): the mpv core and what draws it. A
//! screen outlives its player: one is kept as the spare for the next, as `Players` keeps its core.
//!
//! Threading: every GTK and GL call, and the render context's create, render and free, happen on the GTK main thread;
//! that state lives in a thread-local. The mpv cores (`Arc<MpvSession>`) are shared with the command handlers, through
//! `Players`. mpv's update callback only schedules a redraw on the main loop.
//!
//! The files: `rect` (the maths on the page's boxes), `views` (who has a place and a screen), `edges` (the frameless
//! window's edges); on Linux `state` (the thread-local and the way to the main thread), `window` (the overlay),
//! `placement` (what goes where), `cores` (making and freeing the screens), `render` (their GL drawing), `resize`
//! (dragging the window's edges).

mod edges;
pub mod rect;
mod views;

#[cfg(target_os = "linux")]
mod cores;
#[cfg(target_os = "linux")]
mod placement;
#[cfg(target_os = "linux")]
pub(super) mod render;
#[cfg(target_os = "linux")]
mod resize;
#[cfg(target_os = "linux")]
mod state;
#[cfg(target_os = "linux")]
mod window;

#[cfg(target_os = "linux")]
pub use cores::{ensure_core, release};
#[cfg(target_os = "linux")]
pub use placement::{draw, fit, forget, forget_window, retire, set_fit, set_picture_aspect, set_rect};
#[cfg(target_os = "linux")]
pub use render::{create_render_context_with, render_frame};
#[cfg(target_os = "linux")]
pub use state::{on_main, on_main_later, render_ready};
#[cfg(target_os = "linux")]
pub use window::install;

/// The GTK half's code, for the tests that read it: they run on every platform, and don't depend on which file a function
/// is in.
#[cfg(test)]
pub(super) const SOURCE: &str = concat!(
    include_str!("cores.rs"),
    include_str!("placement.rs"),
    include_str!("render.rs"),
    include_str!("resize.rs"),
    include_str!("state.rs"),
    include_str!("window.rs"),
);

#[cfg(test)]
mod tests {
    use super::*;

    /// The body of the top-level `fn name` in `source` (up to the next line that closes one).
    fn body_of<'a>(source: &'a str, signature: &str) -> &'a str {
        let rest = source.split(signature).nth(1).unwrap_or_else(|| panic!("{signature} not found"));
        // Up to the closing brace at the start of a line, whatever the line endings (CRLF on a Windows checkout).
        let end = rest.find("\n}\n").into_iter().chain(rest.find("\n}\r\n")).min().unwrap_or(rest.len());
        &rest[..end]
    }

    /// A Windows checkout has CRLF line endings: the body still ends at its function's closing brace.
    #[test]
    fn body_of_ends_at_the_closing_brace_with_crlf() {
        let source = "fn a() {\r\n    one();\r\n}\r\nfn b() {\r\n    two();\r\n}\r\n";
        let body = body_of(source, "fn a(");
        assert!(body.contains("one()") && !body.contains("two()"), "{body:?}");
    }

    #[test]
    fn subsurface_is_per_window_source_scan() {
        let source = SOURCE;
        let install = body_of(source, "fn install_now<");
        assert!(install.contains("holder.connect_unrealize(move |_| release_now(slot))"), "the holder's unrealize releases");
        assert!(install.contains("holder.connect_realize(move |holder| on_holder_realize(slot, holder))"), "the holder's realize prepares");
        assert!(body_of(source, "fn on_holder_realize(").contains("prepare_subsurface("));
        for signature in ["fn release_now(", "pub fn retire("] {
            let body = body_of(source, signature);
            let stop = body.find("subsurface::stop").expect("stops the subsurface");
            let free = body.find("free(").expect("frees the screen");
            assert!(stop < free, "{signature}: the render thread frees its render context before the core goes");
        }
    }

    #[test]
    fn a_render_context_goes_before_its_core_source_scan() {
        let body = body_of(SOURCE, "fn free(");
        let context = body.find("mpv_render_context_free").expect("frees the render context");
        let core = body.find("core.shutdown()").expect("destroys the core");
        assert!(context < core);
    }

    #[test]
    fn glarea_is_only_built_on_the_glarea_backend_source_scan() {
        let source = SOURCE;
        let install = body_of(source, "fn install_now<");
        assert!(install.contains("if backend() == Backend::GlArea"), "install_now decides by the backend");
        assert_eq!(install.matches("add_area(").count(), 1, "install_now adds the area once, on the GL area backend");
        assert!(body_of(source, "fn give_up_subsurfaces(").contains("add_area("));
        let add = body_of(source, "fn add_area(");
        assert!(add.find("only_subsurface").unwrap() < add.find("GLArea::new()").unwrap(), "a stream window has none");
    }

    /// The renderer's failure concerns every window; a window that closes, or whose page dies, only itself.
    #[test]
    fn a_window_that_goes_away_takes_only_its_own_players_source_scan() {
        let body = body_of(SOURCE, "fn release_now(");
        assert!(body.contains("player::teardown(slot)") && body.contains("subsurface::stop_all(slot)"));
        assert!(body_of(SOURCE, "fn give_up_subsurfaces(").contains("for slot in slots()"));
        let install = body_of(SOURCE, "fn install_now<");
        assert!(install.contains("connect_destroy("), "a closed window's surface is dropped");
    }

    #[test]
    fn render_failure_reports_fatal_and_falls_back_source_scan() {
        let source = SOURCE;
        let exit = body_of(source, "fn on_render_exit(");
        assert!(exit.contains("backend() == Backend::Subsurface"), "a second renderer's failure finds the first one's fallback");
        assert!(exit.contains("give_up_subsurfaces("));
        let body = body_of(source, "fn give_up_subsurfaces(");
        let fall = body.find("fall_back(").expect("falls back");
        let close = body.find("player::stop_all()").expect("stops mpv");
        let fatal = body.find("player::emit_fatal(").expect("tells the page");
        assert!(fall < close && close < fatal, "fall back, stop mpv, then report");
    }
}

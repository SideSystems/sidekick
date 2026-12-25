//! The native Linux player for live streams and recordings: libmpv drawing under the WebView. Off Linux the commands
//! exist but report the player unavailable.

#[cfg(target_os = "linux")]
pub mod audio_filter;

pub mod backend;

pub mod commands;

#[cfg(target_os = "linux")]
pub mod ffi;

#[cfg(target_os = "linux")]
mod file_source;

#[cfg(target_os = "linux")]
mod gl;

#[cfg(target_os = "linux")]
mod heard;

#[cfg(target_os = "linux")]
pub mod hls;

pub mod loop_range;

#[cfg(target_os = "linux")]
pub mod mpv;

mod owner;

#[cfg(target_os = "linux")]
mod player;

#[cfg(target_os = "linux")]
pub mod protocol;

pub mod players;

pub mod subsurface;

pub mod surface;

#[cfg(target_os = "linux")]
pub use surface::install;

/// The page of window `label` died or is being replaced by a new load: stop its players and hide their video, so
/// neither outlives the UI. Main thread only.
#[cfg(target_os = "linux")]
pub fn stop_for_dead_page(label: &str) {
    // `close_all`, not `teardown`: mpv itself must stop, or it plays its demuxer cache (up to 30 s) under a blank window.
    if let Err(e) = player::close_all(label) {
        log::warn!("native player: could not stop after the page died: {e}");
    }
}

/// Stops the native player and frees mpv before the process exits or restarts. Any thread, any number of times.
pub fn shutdown() {
    #[cfg(target_os = "linux")]
    surface::release();
}

/// Whether libmpv loads and its client API is supported (the render context comes later, at realize).
pub fn libmpv_loaded() -> bool {
    #[cfg(target_os = "linux")]
    {
        ffi::libmpv().is_some()
    }
    #[cfg(not(target_os = "linux"))]
    {
        false
    }
}

/// Whether the native player can run here: libmpv loads, its client API is supported and mpv's render context
/// exists under the window's WebView.
#[tauri::command]
pub fn native_player_available(window: tauri::WebviewWindow) -> bool {
    #[cfg(target_os = "linux")]
    {
        let slot = owner::owners().known(window.label());
        libmpv_loaded() && slot.is_some_and(surface::render_ready)
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = window;
        false
    }
}

/// Whether several native players can play beside each other (multistream tiles and stream windows).
#[tauri::command]
pub fn native_player_many(window: tauri::WebviewWindow) -> bool {
    #[cfg(target_os = "linux")]
    {
        native_player_available(window) && backend::shows_many(backend::backend())
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = window;
        false
    }
}

/// `text` as a URL mpv may load: https only, so a page cannot make mpv open local files or other schemes.
#[cfg(any(target_os = "linux", test))]
pub fn https_url(text: &str) -> Option<reqwest::Url> {
    reqwest::Url::parse(text).ok().filter(|url| url.scheme() == "https")
}

#[cfg(test)]
mod tests {
    #[test]
    fn rejects_non_https_stream_urls() {
        assert!(super::https_url("file:///etc/passwd").is_none());
        assert!(super::https_url("http://example.com/a.m3u8").is_none());
        assert!(super::https_url("not a url").is_none());
        assert_eq!(super::https_url("https://example.com/r.m3u8").map(|u| u.to_string()).as_deref(), Some("https://example.com/r.m3u8"));
    }

    /// `player::teardown` stops only the loader; mpv would play up to 30 s of its cache under a dead page.
    #[test]
    fn dead_page_stops_mpv_not_only_the_loader() {
        let source = include_str!("mod.rs");
        let body = source.split("pub fn stop_for_dead_page(").nth(1).unwrap().split("\n}").next().unwrap();
        assert!(body.contains("player::close_all(label)"), "stop_for_dead_page must stop mpv itself");
    }

    /// The page's rect is left-based; under an RTL locale GTK would mirror `margin-start` and `Align::Start`.
    #[test]
    fn video_area_is_laid_out_left_to_right() {
        assert!(super::surface::SOURCE.contains("area.set_direction(gtk::TextDirection::Ltr)"));
    }

    /// One GL area makes GTK draw the whole window with OpenGL, which "Graphics acceleration: off" promises not to do.
    #[test]
    fn no_gl_area_without_graphics_acceleration() {
        let source = super::surface::SOURCE;
        let body = source.split("fn add_area(").nth(1).unwrap().split("\n}").next().unwrap();
        let guard = body.find("if !crate::browser::active_acceleration()").expect("add_area must check the setting");
        assert!(guard < body.find("gtk::GLArea::new()").unwrap(), "the check must come before the area is made");
        assert_eq!(source.matches("GLArea::new()").count(), 1, "every GL area must come from add_area");
    }

    /// The subsurface can fail while nothing plays: the page still has its old "available", and only a fatal event makes a
    /// live stream go to hls.js (a rejected open alone is a failed source, tried again with mpv).
    #[test]
    fn an_open_without_acceleration_or_renderer_is_fatal() {
        let source = super::surface::SOURCE;
        let body = source.split("pub fn ensure_core(").nth(1).unwrap().split("\n}").next().unwrap();
        let arm = body.split("None if backend() == Backend::GlArea").nth(1).unwrap();
        let before_area = arm.split("add_area()").next().unwrap();
        assert!(before_area.contains("!crate::browser::active_acceleration()") && before_area.contains("fail("));
    }

    #[test]
    fn native_player_shutdown_is_idempotent_without_surface() {
        super::shutdown();
        super::shutdown();
    }
}

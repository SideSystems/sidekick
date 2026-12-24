//! mpv's OpenGL render contexts, and drawing their frames into the GL areas.

use std::ffi::{c_int, c_void, CStr};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use gtk::prelude::*;

use super::rect::{gl_scissor, gl_viewport, relative_to, CssRect};
use super::state::{Redraw, Screen, SURFACE};
use crate::native_player::ffi::{self, mpv_opengl_fbo, mpv_opengl_init_params, mpv_render_param, Libmpv};
use crate::native_player::gl;
use crate::native_player::mpv::MpvSession;

/// Renders of the video areas since the last perf log line (`SIDEKICK_PERF_LOG`).
pub(super) static AREA_RENDERS: AtomicU64 = AtomicU64::new(0);

/// mpv's OpenGL render context on the GL context current on this thread; mpv calls `update(update_ctx)` from its
/// own threads when it has a new frame. `update_ctx` must outlive the context (or the callback be cleared first).
pub fn create_render_context_with(
    lib: &Libmpv,
    session: &MpvSession,
    update: unsafe extern "C" fn(*mut c_void),
    update_ctx: *mut c_void,
) -> Result<*mut ffi::mpv_render_context, String> {
    let mut init = mpv_opengl_init_params {
        get_proc_address: Some(gl::mpv_get_proc_address),
        get_proc_address_ctx: std::ptr::null_mut(),
    };
    let mut params = [
        mpv_render_param {
            type_: ffi::MPV_RENDER_PARAM_API_TYPE,
            data: ffi::MPV_RENDER_API_TYPE_OPENGL.as_ptr() as *mut c_void,
        },
        mpv_render_param {
            type_: ffi::MPV_RENDER_PARAM_OPENGL_INIT_PARAMS,
            data: (&mut init as *mut mpv_opengl_init_params).cast(),
        },
        mpv_render_param {
            type_: ffi::MPV_RENDER_PARAM_INVALID,
            data: std::ptr::null_mut(),
        },
    ];
    let mut ctx = std::ptr::null_mut();
    let rc = session
        .with_raw(|h| {
            // SAFETY: a live handle under the session's read lock; the params outlive the call (mpv copies them);
            // the GLArea's context is current on this thread.
            unsafe { (lib.mpv_render_context_create)(&mut ctx, h, params.as_mut_ptr()) }
        })
        .ok_or("mpv session is shut down")?;
    if rc < 0 || ctx.is_null() {
        // SAFETY: mpv_error_string returns a static NUL-terminated string for any code.
        let msg = unsafe { CStr::from_ptr((lib.mpv_error_string)(rc)) }.to_string_lossy();
        return Err(format!("mpv render context: {msg}"));
    }
    // SAFETY: a context we just created; `update_ctx` outlives it.
    unsafe {
        (lib.mpv_render_context_set_update_callback)(ctx, Some(update), update_ctx)
    };
    Ok(ctx)
}

/// Consumes a video frame into a tiny 2×2 offscreen FBO while the screen's GLArea is hidden (e.g. player scrolled off-screen
/// with audio still playing), so mpv never stalls waiting for a render call and GTK never invalidates the window.
fn drain_hidden_frame(screen: &mut Screen) {
    let Some(area) = screen.area.as_ref().filter(|a| a.is_realized()) else { return };
    let (Some(lib), Some(ctx), Some(gl)) = (ffi::libmpv(), screen.render, screen.gl.as_mut()) else {
        return;
    };
    area.make_current();
    // SAFETY: our live render context, on the main thread with the GLArea's GL context current.
    let flags = unsafe { (lib.mpv_render_context_update)(ctx) };
    if (flags & 1) == 0 {
        return;
    }
    if let Some(fbo) = gl.target(2, 2) {
        let mut target = mpv_opengl_fbo {
            fbo,
            w: 2,
            h: 2,
            internal_format: gl::GL_RGBA8 as c_int,
        };
        let mut flip: c_int = 1;
        let mut params = [
            mpv_render_param {
                type_: ffi::MPV_RENDER_PARAM_OPENGL_FBO,
                data: (&mut target as *mut mpv_opengl_fbo).cast(),
            },
            mpv_render_param {
                type_: ffi::MPV_RENDER_PARAM_FLIP_Y,
                data: (&mut flip as *mut c_int).cast(),
            },
            mpv_render_param {
                type_: ffi::MPV_RENDER_PARAM_INVALID,
                data: std::ptr::null_mut(),
            },
        ];
        // SAFETY: as above; the params outlive the call and the context is current.
        unsafe {
            (lib.mpv_render_context_render)(ctx, params.as_mut_ptr());
        }
    }
}

/// mpv has a new frame (any mpv thread, possibly inside a render call): schedule a redraw, nothing else.
pub(super) unsafe extern "C" fn on_update(ctx: *mut c_void) {
    let redraw = ctx as *const Redraw;
    // SAFETY: the `Redraw` its screen keeps until it has cleared this callback; the count taken here is given back by
    // the `Arc` made of it.
    let redraw = unsafe {
        Arc::increment_strong_count(redraw);
        Arc::from_raw(redraw)
    };
    if !redraw.pending.swap(true, Ordering::SeqCst) {
        // Always queued, never run inline: the render handler may be on the stack with the surface borrowed.
        glib::idle_add_once(move || {
            redraw.pending.store(false, Ordering::SeqCst);
            let Some(area) = redraw.area.upgrade() else { return };
            if area.is_visible() {
                return area.queue_render();
            }
            SURFACE.with(|s| {
                let Ok(mut s) = s.try_borrow_mut() else { return };
                let screen = s.as_mut().and_then(|s| s.views.find(|screen| screen.area.as_ref() == Some(&area)));
                if let Some((_, screen)) = screen {
                    drain_hidden_frame(screen);
                }
            });
        });
    }
}

pub(super) fn render(area: &gtk::GLArea) {
    AREA_RENDERS.fetch_add(1, Ordering::Relaxed);
    SURFACE.with(|s| {
        let mut s = s.borrow_mut();
        let Some(s) = s.as_mut() else { return };
        let Some((page_rect, screen)) = s.views.find(|screen| screen.area.as_ref() == Some(area)) else { return };
        let Some(gl) = screen.gl.as_mut() else { return };
        let scale = area.scale_factor().max(1);
        let (w, h) = (
            area.allocated_width() * scale,
            area.allocated_height() * scale,
        );
        let framebuffer = gl.bound_framebuffer();
        // In the area's own coordinates: it sits at `placed`, not at the window's origin.
        let rect = match screen.placed {
            Some(b) => relative_to(&page_rect, &b),
            None => CssRect::default(),
        };
        let viewport = gl_viewport(&rect, f64::from(scale), h);
        let scissor = gl_scissor(&rect, f64::from(scale), h);
        let mut drawn = false;
        if let (Some(lib), Some(ctx)) = (ffi::libmpv(), screen.render) {
            // SAFETY: our live render context, on the thread that created it.
            unsafe { (lib.mpv_render_context_update)(ctx) };
            // A hidden player still takes its frames (tiny target), so mpv's video output never waits on us.
            let (tw, th) = (viewport.2.max(2), viewport.3.max(2));
            if let Some(fbo) = gl.target(tw, th) {
                let mut target = mpv_opengl_fbo {
                    fbo,
                    w: tw,
                    h: th,
                    internal_format: gl::GL_RGBA8 as c_int,
                };
                let mut flip: c_int = 1;
                let mut params = [
                    mpv_render_param {
                        type_: ffi::MPV_RENDER_PARAM_OPENGL_FBO,
                        data: (&mut target as *mut mpv_opengl_fbo).cast(),
                    },
                    mpv_render_param {
                        type_: ffi::MPV_RENDER_PARAM_FLIP_Y,
                        data: (&mut flip as *mut c_int).cast(),
                    },
                    mpv_render_param {
                        type_: ffi::MPV_RENDER_PARAM_INVALID,
                        data: std::ptr::null_mut(),
                    },
                ];
                // SAFETY: as above; the params outlive the call and the GLArea's context is current.
                let rc = unsafe { (lib.mpv_render_context_render)(ctx, params.as_mut_ptr()) };
                drawn = rc >= 0;
            }
        }
        let viewport = if drawn { viewport } else { (0, 0, 0, 0) };
        gl.present(
            framebuffer,
            w,
            h,
            viewport,
            scissor,
            (page_rect.radius * f64::from(scale)) as f32,
        );
    });
}

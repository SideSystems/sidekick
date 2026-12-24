//! The render thread's drawing: its own EGL context on GTK's `wl_display`, a `wl_egl_window` on the subsurface, and
//! mpv's render context, presented with the same rounded-corner shader as the GL area.

use std::ffi::c_void;
use std::sync::Arc;

use khronos_egl as egl;
use wayland_client::protocol::wl_surface::WlSurface;
use wayland_client::Proxy;

use super::render_loop::{Geometry, Renderer, Shared};
use crate::native_player::ffi::{self, mpv_opengl_fbo, mpv_render_param, Libmpv};
use crate::native_player::gl::{self, Gl};
use crate::native_player::mpv::MpvSession;
use crate::native_player::surface::rect::{gl_scissor, gl_viewport};

type Egl = egl::DynamicInstance<egl::EGL1_4>;

pub struct EglRenderer {
    egl: Egl,
    dpy: egl::Display,
    context: egl::Context,
    esurf: egl::Surface,
    wl_egl: wayland_egl::WlEglSurface,
    surface: WlSurface,
    gl: Option<Gl>,
    lib: &'static Libmpv,
    session: Arc<MpvSession>,
    render: *mut ffi::mpv_render_context,
    /// Keeps the update callback's target alive while the render context exists.
    _shared: Arc<Shared>,
    buffer_scale: i32,
    size: (i32, i32),
}

unsafe extern "C" fn on_update(ctx: *mut c_void) {
    // SAFETY: `ctx` is the `Shared` the renderer keeps alive until it clears this callback.
    unsafe { &*(ctx as *const Shared) }.wake();
}

impl EglRenderer {
    /// Sets up EGL, GL and mpv's render context for `surface`. On the render thread.
    pub fn new(
        display: *mut c_void,
        surface: WlSurface,
        session: Arc<MpvSession>,
        shared: Arc<Shared>,
    ) -> Result<Self, String> {
        let lib = ffi::libmpv().ok_or("libmpv is not available")?;
        // SAFETY: loads the system libEGL.
        let egl = unsafe { Egl::load_required() }.map_err(|e| format!("libEGL: {e}"))?;
        // SAFETY: GTK's live wl_display as the native display.
        let dpy = unsafe { egl.get_display(display) }.ok_or("no EGL display")?;
        egl.initialize(dpy).map_err(|e| format!("eglInitialize: {e}"))?;
        egl.bind_api(egl::OPENGL_API).map_err(|e| format!("eglBindAPI: {e}"))?;
        let attrs = [
            egl::RED_SIZE, 8, egl::GREEN_SIZE, 8, egl::BLUE_SIZE, 8, egl::ALPHA_SIZE, 8,
            egl::SURFACE_TYPE, egl::WINDOW_BIT, egl::RENDERABLE_TYPE, egl::OPENGL_BIT, egl::NONE,
        ];
        let config = egl
            .choose_first_config(dpy, &attrs)
            .map_err(|e| format!("eglChooseConfig: {e}"))?
            .ok_or("no RGBA8 GL config")?;
        let ctx_attrs = [
            egl::CONTEXT_MAJOR_VERSION, 3, egl::CONTEXT_MINOR_VERSION, 2,
            egl::CONTEXT_OPENGL_PROFILE_MASK, egl::CONTEXT_OPENGL_CORE_PROFILE_BIT, egl::NONE,
        ];
        let context = egl.create_context(dpy, config, None, &ctx_attrs).map_err(|e| format!("eglCreateContext: {e}"))?;
        let wl_egl = wayland_egl::WlEglSurface::new(surface.id(), 1, 1).map_err(|e| format!("wl_egl_window: {e}"))?;
        // SAFETY: a live wl_egl_window for our surface.
        let esurf = unsafe { egl.create_window_surface(dpy, config, wl_egl.ptr() as egl::NativeWindowType, None) }
            .map_err(|e| format!("eglCreateWindowSurface: {e}"))?;
        egl.make_current(dpy, Some(esurf), Some(esurf), Some(context)).map_err(|e| format!("eglMakeCurrent: {e}"))?;
        // Never block on frame callbacks: a hidden window stops them, and mpv must keep getting its frames drawn.
        let _ = egl.swap_interval(dpy, 0);
        let gl = Gl::new(false)?;
        let render = crate::native_player::surface::create_render_context_with(
            lib,
            &session,
            on_update,
            Arc::as_ptr(&shared) as *mut c_void,
        )?;
        Ok(Self {
            egl,
            dpy,
            context,
            esurf,
            wl_egl,
            surface,
            gl: Some(gl),
            lib,
            session,
            render,
            _shared: shared,
            buffer_scale: 1,
            size: (1, 1),
        })
    }
}

impl Renderer for EglRenderer {
    fn resize(&mut self, w: i32, h: i32) {
        self.wl_egl.resize(w, h, 0, 0);
        self.size = (w, h);
    }

    fn new_frame(&mut self) -> bool {
        // SAFETY: our render context, current on this thread.
        (unsafe { (self.lib.mpv_render_context_update)(self.render) } & 1) != 0
    }

    fn draw(&mut self, g: &Geometry) -> Result<(), String> {
        let Some(gl) = self.gl.as_mut() else { return Err("no GL".into()) };
        let scale = if g.visible { g.scale.max(1) } else { 1 };
        let (viewport, scissor) = if g.visible {
            (
                gl_viewport(&g.rel, f64::from(scale), self.size.1),
                gl_scissor(&g.rel, f64::from(scale), self.size.1),
            )
        } else {
            ((0, 0, 0, 0), None)
        };
        let (tw, th) = (viewport.2.max(2), viewport.3.max(2));
        let fbo = gl.target(tw, th).ok_or("the offscreen framebuffer is incomplete")?;
        let mut target = mpv_opengl_fbo { fbo, w: tw, h: th, internal_format: gl::GL_RGBA8 as i32 };
        let mut flip: i32 = 1;
        let mut params = [
            mpv_render_param { type_: ffi::MPV_RENDER_PARAM_OPENGL_FBO, data: (&mut target as *mut mpv_opengl_fbo).cast() },
            mpv_render_param { type_: ffi::MPV_RENDER_PARAM_FLIP_Y, data: (&mut flip as *mut i32).cast() },
            mpv_render_param { type_: ffi::MPV_RENDER_PARAM_INVALID, data: std::ptr::null_mut() },
        ];
        // SAFETY: our render context, current on this thread; the params outlive the call.
        let rc = unsafe { (self.lib.mpv_render_context_render)(self.render, params.as_mut_ptr()) };
        let viewport = if rc >= 0 { viewport } else { (0, 0, 0, 0) };
        gl.present(0, self.size.0, self.size.1, viewport, scissor, (g.rel.radius * f64::from(scale)) as f32);
        // The buffer is `size` device px, a multiple of `scale` (the hidden 1×1 buffer goes with scale 1), so the
        // compositor never sees a buffer its scale doesn't divide. Committed by the swap below.
        if scale != self.buffer_scale {
            self.surface.set_buffer_scale(scale);
            self.buffer_scale = scale;
        }
        self.egl.swap_buffers(self.dpy, self.esurf).map_err(|e| format!("eglSwapBuffers: {e}"))
    }
}

impl Drop for EglRenderer {
    /// Frees mpv's render context while the core is alive, then GL and EGL. On the render thread.
    fn drop(&mut self) {
        let (lib, render) = (self.lib, self.render);
        let freed = self.session.with_raw(|_| {
            // SAFETY: our render context, freed once, its core alive (read lock), the context current.
            unsafe {
                (lib.mpv_render_context_set_update_callback)(render, None, std::ptr::null_mut());
                (lib.mpv_render_context_free)(render);
            }
        });
        if freed.is_none() {
            log::warn!("native player: the mpv core was gone before its subsurface render context was freed");
        }
        if let Some(gl) = self.gl.take() {
            gl.destroy();
        }
        let _ = self.egl.make_current(self.dpy, None, None, None);
        let _ = self.egl.destroy_surface(self.dpy, self.esurf);
        let _ = self.egl.destroy_context(self.dpy, self.context);
    }
}

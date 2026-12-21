//! The little OpenGL the video surface needs: function lookup through EGL (also what mpv's render API gets), an
//! offscreen target mpv renders into, and a textured quad with a rounded-rect alpha mask that puts it on screen.
//!
//! Everything here runs on the GTK main thread with the GLArea's context current. The shaders are written for both
//! desktop GL 3.2 core (`#version 150`, what GtkGLArea asks for by default) and GLES 3.0 (`GDK_GL=gles`).

#![allow(clippy::upper_case_acronyms)]

use std::ffi::{c_char, c_void, CStr, CString};
use std::sync::OnceLock;

use libloading::Library;

type GLenum = u32;
type GLuint = u32;
type GLint = i32;
type GLsizei = i32;
type GLfloat = f32;
type GLbitfield = u32;
type GLboolean = u8;
type GLsizeiptr = isize;

pub const GL_FRAMEBUFFER: GLenum = 0x8D40;
pub const GL_FRAMEBUFFER_BINDING: GLenum = 0x8CA6;
const GL_COLOR_ATTACHMENT0: GLenum = 0x8CE0;
const GL_FRAMEBUFFER_COMPLETE: GLenum = 0x8CD5;
const GL_TEXTURE_2D: GLenum = 0x0DE1;
const GL_RGBA: GLenum = 0x1908;
pub const GL_RGBA8: GLenum = 0x8058;
const GL_UNSIGNED_BYTE: GLenum = 0x1401;
const GL_TEXTURE_MIN_FILTER: GLenum = 0x2801;
const GL_TEXTURE_MAG_FILTER: GLenum = 0x2800;
const GL_LINEAR: GLint = 0x2601;
const GL_TEXTURE_WRAP_S: GLenum = 0x2802;
const GL_TEXTURE_WRAP_T: GLenum = 0x2803;
const GL_CLAMP_TO_EDGE: GLint = 0x812F;
const GL_TEXTURE0: GLenum = 0x84C0;
const GL_ARRAY_BUFFER: GLenum = 0x8892;
const GL_STATIC_DRAW: GLenum = 0x88E4;
const GL_FLOAT: GLenum = 0x1406;
const GL_TRIANGLE_STRIP: GLenum = 0x0005;
const GL_VERTEX_SHADER: GLenum = 0x8B31;
const GL_FRAGMENT_SHADER: GLenum = 0x8B30;
const GL_COMPILE_STATUS: GLenum = 0x8B81;
const GL_LINK_STATUS: GLenum = 0x8B82;
const GL_COLOR_BUFFER_BIT: GLbitfield = 0x4000;
const GL_BLEND: GLenum = 0x0BE2;
const GL_SCISSOR_TEST: GLenum = 0x0C11;
const GL_DEPTH_TEST: GLenum = 0x0B71;
const GL_CULL_FACE: GLenum = 0x0B44;

fn egl() -> Option<&'static Library> {
    static EGL: OnceLock<Option<Library>> = OnceLock::new();
    EGL.get_or_init(|| {
        // SAFETY: the system's EGL loader; GTK has usually loaded it already.
        match unsafe { Library::new("libEGL.so.1") } {
            Ok(lib) => Some(lib),
            Err(e) => {
                log::warn!("native player: libEGL.so.1 did not load: {e}");
                None
            }
        }
    })
    .as_ref()
}

type EglGetProcAddress = unsafe extern "C" fn(*const c_char) -> *mut c_void;

fn egl_get_proc_address() -> Option<EglGetProcAddress> {
    static F: OnceLock<Option<EglGetProcAddress>> = OnceLock::new();
    *F.get_or_init(|| {
        // SAFETY: eglGetProcAddress has this signature in every EGL version.
        egl().and_then(|lib| {
            unsafe { lib.get::<EglGetProcAddress>(b"eglGetProcAddress\0") }
                .ok()
                .map(|f| *f)
        })
    })
}

/// A GL function's address, null when unknown. With libglvnd (and EGL 1.5) this resolves core functions too, and
/// the returned stubs dispatch to whatever context is current, GLX or EGL.
pub fn proc_address(name: &CStr) -> *mut c_void {
    match egl_get_proc_address() {
        // SAFETY: a NUL-terminated name.
        Some(f) => unsafe { f(name.as_ptr()) },
        None => std::ptr::null_mut(),
    }
}

/// `mpv_opengl_init_params::get_proc_address`.
pub unsafe extern "C" fn mpv_get_proc_address(
    _ctx: *mut c_void,
    name: *const c_char,
) -> *mut c_void {
    if name.is_null() {
        return std::ptr::null_mut();
    }
    // SAFETY: mpv passes a NUL-terminated name.
    proc_address(unsafe { CStr::from_ptr(name) })
}

macro_rules! gl_functions {
    ($( $name:ident : fn($($arg:ty),*) $(-> $ret:ty)? ),+ $(,)?) => {
        /// The GL functions the surface calls, resolved for the current context.
        #[allow(non_snake_case)]
        struct Fns {
            $( $name: unsafe extern "C" fn($($arg),*) $(-> $ret)?, )+
        }

        impl Fns {
            fn load() -> Result<Fns, String> {
                Ok(Fns {
                    $(
                        $name: {
                            let p = proc_address(&CString::new(stringify!($name)).expect("no NUL"));
                            if p.is_null() {
                                return Err(format!("GL function {} is missing", stringify!($name)));
                            }
                            // SAFETY: the declared signature is the one in the GL headers.
                            unsafe { std::mem::transmute::<*mut c_void, unsafe extern "C" fn($($arg),*) $(-> $ret)?>(p) }
                        },
                    )+
                })
            }
        }
    };
}

gl_functions! {
    glGetIntegerv: fn(GLenum, *mut GLint),
    glViewport: fn(GLint, GLint, GLsizei, GLsizei),
    glClearColor: fn(GLfloat, GLfloat, GLfloat, GLfloat),
    glClear: fn(GLbitfield),
    glDisable: fn(GLenum),
    glEnable: fn(GLenum),
    glScissor: fn(GLint, GLint, GLsizei, GLsizei),
    glDrawArrays: fn(GLenum, GLint, GLsizei),
    glGenTextures: fn(GLsizei, *mut GLuint),
    glDeleteTextures: fn(GLsizei, *const GLuint),
    glBindTexture: fn(GLenum, GLuint),
    glActiveTexture: fn(GLenum),
    glTexImage2D: fn(GLenum, GLint, GLint, GLsizei, GLsizei, GLint, GLenum, GLenum, *const c_void),
    glTexParameteri: fn(GLenum, GLenum, GLint),
    glGenFramebuffers: fn(GLsizei, *mut GLuint),
    glDeleteFramebuffers: fn(GLsizei, *const GLuint),
    glBindFramebuffer: fn(GLenum, GLuint),
    glFramebufferTexture2D: fn(GLenum, GLenum, GLenum, GLuint, GLint),
    glCheckFramebufferStatus: fn(GLenum) -> GLenum,
    glGenBuffers: fn(GLsizei, *mut GLuint),
    glDeleteBuffers: fn(GLsizei, *const GLuint),
    glBindBuffer: fn(GLenum, GLuint),
    glBufferData: fn(GLenum, GLsizeiptr, *const c_void, GLenum),
    glGenVertexArrays: fn(GLsizei, *mut GLuint),
    glDeleteVertexArrays: fn(GLsizei, *const GLuint),
    glBindVertexArray: fn(GLuint),
    glVertexAttribPointer: fn(GLuint, GLint, GLenum, GLboolean, GLsizei, *const c_void),
    glEnableVertexAttribArray: fn(GLuint),
    glCreateShader: fn(GLenum) -> GLuint,
    glDeleteShader: fn(GLuint),
    glShaderSource: fn(GLuint, GLsizei, *const *const c_char, *const GLint),
    glCompileShader: fn(GLuint),
    glGetShaderiv: fn(GLuint, GLenum, *mut GLint),
    glGetShaderInfoLog: fn(GLuint, GLsizei, *mut GLsizei, *mut c_char),
    glCreateProgram: fn() -> GLuint,
    glDeleteProgram: fn(GLuint),
    glAttachShader: fn(GLuint, GLuint),
    glBindAttribLocation: fn(GLuint, GLuint, *const c_char),
    glLinkProgram: fn(GLuint),
    glGetProgramiv: fn(GLuint, GLenum, *mut GLint),
    glGetProgramInfoLog: fn(GLuint, GLsizei, *mut GLsizei, *mut c_char),
    glUseProgram: fn(GLuint),
    glGetUniformLocation: fn(GLuint, *const c_char) -> GLint,
    glUniform1i: fn(GLint, GLint),
    glUniform1f: fn(GLint, GLfloat),
    glUniform2f: fn(GLint, GLfloat, GLfloat),
}

const VERTEX: &str = "
in vec2 pos;
out vec2 uv;
void main() {
    uv = pos * 0.5 + 0.5;
    gl_Position = vec4(pos, 0.0, 1.0);
}
";

/// The video, faded out over one pixel past a rounded rectangle that fills the viewport; premultiplied, as
/// GtkGLArea composites it.
const FRAGMENT: &str = "
uniform sampler2D tex;
uniform vec2 size;
uniform float radius;
in vec2 uv;
out vec4 color;
void main() {
    vec2 half_size = size * 0.5;
    vec2 q = abs(uv * size - half_size) - (half_size - vec2(radius));
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius;
    float a = clamp(0.5 - d, 0.0, 1.0);
    vec4 c = texture(tex, uv);
    color = vec4(c.rgb * a, a);
}
";

/// The compiled quad and the offscreen target. Free it with [`Gl::destroy`] while the context is current.
pub struct Gl {
    f: Fns,
    program: GLuint,
    vao: GLuint,
    vbo: GLuint,
    u_tex: GLint,
    u_size: GLint,
    u_radius: GLint,
    fbo: GLuint,
    tex: GLuint,
    target_size: (i32, i32),
}

impl Gl {
    /// Loads the functions and builds the quad, for a GLES context when `es`.
    pub fn new(es: bool) -> Result<Gl, String> {
        let f = Fns::load()?;
        let header = if es {
            "#version 300 es\nprecision highp float;\n"
        } else {
            "#version 150\n"
        };
        // SAFETY: the context is current (caller's contract) and every pointer passed lives for the call.
        unsafe {
            let vs = compile(&f, GL_VERTEX_SHADER, &format!("{header}{VERTEX}"))?;
            let fs = match compile(&f, GL_FRAGMENT_SHADER, &format!("{header}{FRAGMENT}")) {
                Ok(fs) => fs,
                Err(e) => {
                    (f.glDeleteShader)(vs);
                    return Err(e);
                }
            };
            let program = (f.glCreateProgram)();
            (f.glAttachShader)(program, vs);
            (f.glAttachShader)(program, fs);
            (f.glBindAttribLocation)(program, 0, c"pos".as_ptr());
            (f.glLinkProgram)(program);
            (f.glDeleteShader)(vs);
            (f.glDeleteShader)(fs);
            let mut ok = 0;
            (f.glGetProgramiv)(program, GL_LINK_STATUS, &mut ok);
            if ok == 0 {
                let mut log = [0 as c_char; 1024];
                (f.glGetProgramInfoLog)(
                    program,
                    log.len() as GLsizei,
                    std::ptr::null_mut(),
                    log.as_mut_ptr(),
                );
                (f.glDeleteProgram)(program);
                return Err(format!(
                    "GL link: {}",
                    CStr::from_ptr(log.as_ptr()).to_string_lossy().trim()
                ));
            }
            let u_tex = (f.glGetUniformLocation)(program, c"tex".as_ptr());
            let u_size = (f.glGetUniformLocation)(program, c"size".as_ptr());
            let u_radius = (f.glGetUniformLocation)(program, c"radius".as_ptr());

            let quad: [GLfloat; 8] = [-1.0, -1.0, 1.0, -1.0, -1.0, 1.0, 1.0, 1.0];
            let (mut vao, mut vbo) = (0, 0);
            (f.glGenVertexArrays)(1, &mut vao);
            (f.glBindVertexArray)(vao);
            (f.glGenBuffers)(1, &mut vbo);
            (f.glBindBuffer)(GL_ARRAY_BUFFER, vbo);
            (f.glBufferData)(
                GL_ARRAY_BUFFER,
                size_of_val(&quad) as GLsizeiptr,
                quad.as_ptr().cast(),
                GL_STATIC_DRAW,
            );
            (f.glVertexAttribPointer)(0, 2, GL_FLOAT, 0, 0, std::ptr::null());
            (f.glEnableVertexAttribArray)(0);
            (f.glBindVertexArray)(0);
            (f.glBindBuffer)(GL_ARRAY_BUFFER, 0);

            let (mut fbo, mut tex) = (0, 0);
            (f.glGenFramebuffers)(1, &mut fbo);
            (f.glGenTextures)(1, &mut tex);
            Ok(Gl {
                f,
                program,
                vao,
                vbo,
                u_tex,
                u_size,
                u_radius,
                fbo,
                tex,
                target_size: (0, 0),
            })
        }
    }

    /// The framebuffer bound now (GtkGLArea's own, inside its render signal).
    pub fn bound_framebuffer(&self) -> GLint {
        let mut fbo = 0;
        // SAFETY: valid enum and out pointer; context current.
        unsafe { (self.f.glGetIntegerv)(GL_FRAMEBUFFER_BINDING, &mut fbo) };
        fbo
    }

    /// The offscreen framebuffer, its texture (re)allocated to `w`×`h` first. `None` if it is incomplete.
    pub fn target(&mut self, w: i32, h: i32) -> Option<GLint> {
        let f = &self.f;
        // SAFETY: our own objects; context current.
        unsafe {
            if self.target_size != (w, h) {
                (f.glBindTexture)(GL_TEXTURE_2D, self.tex);
                (f.glTexImage2D)(
                    GL_TEXTURE_2D,
                    0,
                    GL_RGBA8 as GLint,
                    w,
                    h,
                    0,
                    GL_RGBA,
                    GL_UNSIGNED_BYTE,
                    std::ptr::null(),
                );
                (f.glTexParameteri)(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
                (f.glTexParameteri)(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
                (f.glTexParameteri)(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
                (f.glTexParameteri)(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
                (f.glBindTexture)(GL_TEXTURE_2D, 0);
                (f.glBindFramebuffer)(GL_FRAMEBUFFER, self.fbo);
                (f.glFramebufferTexture2D)(
                    GL_FRAMEBUFFER,
                    GL_COLOR_ATTACHMENT0,
                    GL_TEXTURE_2D,
                    self.tex,
                    0,
                );
                let status = (f.glCheckFramebufferStatus)(GL_FRAMEBUFFER);
                if status != GL_FRAMEBUFFER_COMPLETE {
                    log::warn!(
                        "native player: offscreen framebuffer {w}x{h} incomplete ({status:#x})"
                    );
                    self.target_size = (0, 0);
                    return None;
                }
                self.target_size = (w, h);
            }
        }
        Some(self.fbo as GLint)
    }

    /// Clears `screen_fbo` (`w`×`h`) to transparent, then draws the offscreen target into `viewport` with corners
    /// of `radius` device px, only inside `scissor` when there is one (the part of the player on screen). An empty
    /// viewport only clears.
    pub fn present(
        &self,
        screen_fbo: GLint,
        w: i32,
        h: i32,
        viewport: (i32, i32, i32, i32),
        scissor: Option<(i32, i32, i32, i32)>,
        radius: f32,
    ) {
        let f = &self.f;
        let (vx, vy, vw, vh) = viewport;
        // SAFETY: our own objects and GtkGLArea's framebuffer; context current.
        unsafe {
            (f.glBindFramebuffer)(GL_FRAMEBUFFER, screen_fbo as GLuint);
            for cap in [GL_BLEND, GL_SCISSOR_TEST, GL_DEPTH_TEST, GL_CULL_FACE] {
                (f.glDisable)(cap);
            }
            (f.glViewport)(0, 0, w, h);
            (f.glClearColor)(0.0, 0.0, 0.0, 0.0);
            (f.glClear)(GL_COLOR_BUFFER_BIT);
            if vw <= 0 || vh <= 0 || self.target_size == (0, 0) {
                return;
            }
            (f.glViewport)(vx, vy, vw, vh);
            (f.glUseProgram)(self.program);
            (f.glActiveTexture)(GL_TEXTURE0);
            (f.glBindTexture)(GL_TEXTURE_2D, self.tex);
            (f.glUniform1i)(self.u_tex, 0);
            (f.glUniform2f)(self.u_size, vw as GLfloat, vh as GLfloat);
            (f.glUniform1f)(self.u_radius, radius.clamp(0.0, vw.min(vh) as f32 / 2.0));
            (f.glBindVertexArray)(self.vao);
            if let Some((sx, sy, sw, sh)) = scissor {
                (f.glEnable)(GL_SCISSOR_TEST);
                (f.glScissor)(sx, sy, sw.max(0), sh.max(0));
            }
            (f.glDrawArrays)(GL_TRIANGLE_STRIP, 0, 4);
            // GTK draws with the scissor test off.
            (f.glDisable)(GL_SCISSOR_TEST);
            (f.glBindVertexArray)(0);
            (f.glBindTexture)(GL_TEXTURE_2D, 0);
            (f.glUseProgram)(0);
        }
    }

    /// Frees the GL objects; the context must be current.
    pub fn destroy(self) {
        let f = &self.f;
        // SAFETY: our own objects; context current.
        unsafe {
            (f.glDeleteFramebuffers)(1, &self.fbo);
            (f.glDeleteTextures)(1, &self.tex);
            (f.glDeleteBuffers)(1, &self.vbo);
            (f.glDeleteVertexArrays)(1, &self.vao);
            (f.glDeleteProgram)(self.program);
        }
    }
}

/// # Safety
/// The context must be current.
unsafe fn compile(f: &Fns, kind: GLenum, source: &str) -> Result<GLuint, String> {
    let source = CString::new(source).map_err(|_| "shader source contains NUL")?;
    let shader = (f.glCreateShader)(kind);
    let ptr = source.as_ptr();
    (f.glShaderSource)(shader, 1, &ptr, std::ptr::null());
    (f.glCompileShader)(shader);
    let mut ok = 0;
    (f.glGetShaderiv)(shader, GL_COMPILE_STATUS, &mut ok);
    if ok == 0 {
        let mut log = [0 as c_char; 1024];
        (f.glGetShaderInfoLog)(
            shader,
            log.len() as GLsizei,
            std::ptr::null_mut(),
            log.as_mut_ptr(),
        );
        (f.glDeleteShader)(shader);
        return Err(format!(
            "GL shader: {}",
            CStr::from_ptr(log.as_ptr()).to_string_lossy().trim()
        ));
    }
    Ok(shader)
}

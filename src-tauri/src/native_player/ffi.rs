//! libmpv, loaded at runtime. It is never linked: the AppImage and the .deb must start on machines without it, and
//! the system's copy is the one that matches the user's GPU drivers. The declarations follow mpv's client.h,
//! render.h, render_gl.h and stream_cb.h.

// The C names are kept so the code reads against mpv's headers; most of the surface is used by the later player tasks.
#![allow(non_camel_case_types, dead_code)]

use std::ffi::{c_char, c_double, c_int, c_ulong, c_void};
use std::sync::OnceLock;

use libloading::Library;

/// The client API this code was written against starts at 2.0.
const MIN_CLIENT_API: u32 = 2 << 16;

pub const MPV_FORMAT_NONE: c_int = 0;
pub const MPV_FORMAT_STRING: c_int = 1;
pub const MPV_FORMAT_FLAG: c_int = 3;
pub const MPV_FORMAT_INT64: c_int = 4;
pub const MPV_FORMAT_DOUBLE: c_int = 5;

/// `mpv_error`: what a stream open callback returns for a URI it can't open.
pub const MPV_ERROR_LOADING_FAILED: c_int = -13;

pub const MPV_EVENT_NONE: c_int = 0;
pub const MPV_EVENT_SHUTDOWN: c_int = 1;
pub const MPV_EVENT_LOG_MESSAGE: c_int = 2;
pub const MPV_EVENT_START_FILE: c_int = 6;
pub const MPV_EVENT_END_FILE: c_int = 7;
pub const MPV_EVENT_FILE_LOADED: c_int = 8;
pub const MPV_EVENT_VIDEO_RECONFIG: c_int = 17;
pub const MPV_EVENT_SEEK: c_int = 20;
pub const MPV_EVENT_PLAYBACK_RESTART: c_int = 21;
pub const MPV_EVENT_PROPERTY_CHANGE: c_int = 22;

/// `mpv_end_file_reason`: the file could not be opened or played.
pub const MPV_END_FILE_REASON_ERROR: c_int = 4;
/// The file was a playlist: mpv goes on with its entries, as files of their own.
pub const MPV_END_FILE_REASON_REDIRECT: c_int = 5;

pub const MPV_RENDER_PARAM_INVALID: c_int = 0;
pub const MPV_RENDER_PARAM_API_TYPE: c_int = 1;
pub const MPV_RENDER_PARAM_OPENGL_INIT_PARAMS: c_int = 2;
pub const MPV_RENDER_PARAM_OPENGL_FBO: c_int = 3;
pub const MPV_RENDER_PARAM_FLIP_Y: c_int = 4;
pub const MPV_RENDER_PARAM_ADVANCED_CONTROL: c_int = 10;
pub const MPV_RENDER_PARAM_BLOCK_FOR_TARGET_TIME: c_int = 12;

/// `MPV_RENDER_API_TYPE_OPENGL`, NUL-terminated for `MPV_RENDER_PARAM_API_TYPE`.
pub const MPV_RENDER_API_TYPE_OPENGL: &[u8] = b"opengl\0";
pub const MPV_RENDER_UPDATE_FRAME: u64 = 1;

#[repr(C)]
pub struct mpv_handle {
    _private: [u8; 0],
}

#[repr(C)]
pub struct mpv_render_context {
    _private: [u8; 0],
}

#[repr(C)]
pub struct mpv_event {
    pub event_id: c_int,
    pub error: c_int,
    pub reply_userdata: u64,
    pub data: *mut c_void,
}

#[repr(C)]
pub struct mpv_event_property {
    pub name: *const c_char,
    pub format: c_int,
    pub data: *mut c_void,
}

#[repr(C)]
pub struct mpv_event_log_message {
    pub prefix: *const c_char,
    pub level: *const c_char,
    pub text: *const c_char,
    pub log_level: c_int,
}

/// `playlist_entry_id` tells the files of one core apart.
#[repr(C)]
pub struct mpv_event_start_file {
    pub playlist_entry_id: i64,
}

#[repr(C)]
pub struct mpv_event_end_file {
    pub reason: c_int,
    /// An `mpv_error`, with `MPV_END_FILE_REASON_ERROR`.
    pub error: c_int,
    pub playlist_entry_id: i64,
    pub playlist_insert_id: i64,
    pub playlist_insert_num_entries: c_int,
}

#[repr(C)]
pub struct mpv_render_param {
    pub type_: c_int,
    pub data: *mut c_void,
}

#[repr(C)]
pub struct mpv_opengl_init_params {
    pub get_proc_address: Option<unsafe extern "C" fn(ctx: *mut c_void, name: *const c_char) -> *mut c_void>,
    pub get_proc_address_ctx: *mut c_void,
}

#[repr(C)]
pub struct mpv_opengl_fbo {
    pub fbo: c_int,
    pub w: c_int,
    pub h: c_int,
    pub internal_format: c_int,
}

pub type mpv_stream_cb_read_fn = unsafe extern "C" fn(cookie: *mut c_void, buf: *mut c_char, nbytes: u64) -> i64;
pub type mpv_stream_cb_seek_fn = unsafe extern "C" fn(cookie: *mut c_void, offset: i64) -> i64;
pub type mpv_stream_cb_size_fn = unsafe extern "C" fn(cookie: *mut c_void) -> i64;
pub type mpv_stream_cb_close_fn = unsafe extern "C" fn(cookie: *mut c_void);
pub type mpv_stream_cb_cancel_fn = unsafe extern "C" fn(cookie: *mut c_void);
pub type mpv_stream_cb_open_ro_fn =
    unsafe extern "C" fn(user_data: *mut c_void, uri: *mut c_char, info: *mut mpv_stream_cb_info) -> c_int;
pub type mpv_render_update_fn = unsafe extern "C" fn(cb_ctx: *mut c_void);

#[repr(C)]
pub struct mpv_stream_cb_info {
    pub cookie: *mut c_void,
    pub read_fn: Option<mpv_stream_cb_read_fn>,
    pub seek_fn: Option<mpv_stream_cb_seek_fn>,
    pub size_fn: Option<mpv_stream_cb_size_fn>,
    pub close_fn: Option<mpv_stream_cb_close_fn>,
    /// Since client API 1.106: interrupts a blocked read_fn.
    pub cancel_fn: Option<mpv_stream_cb_cancel_fn>,
}

macro_rules! libmpv_symbols {
    ($( $name:ident : $ty:ty ),+ $(,)?) => {
        /// The libmpv functions this app uses, resolved once. `_lib` keeps the shared object mapped for as long as
        /// the pointers exist.
        #[allow(non_snake_case)]
        pub struct Libmpv {
            _lib: Library,
            $( pub $name: $ty, )+
        }

        impl Libmpv {
            fn from_library(lib: Library) -> Option<Libmpv> {
                $(
                    // SAFETY: the declared signature is the one in mpv's headers; the pointer is only used while `_lib` is alive.
                    let $name: $ty = match unsafe { lib.get::<$ty>(concat!(stringify!($name), "\0").as_bytes()) } {
                        Ok(symbol) => *symbol,
                        Err(e) => {
                            log::warn!("libmpv: symbol {} is missing: {e}", stringify!($name));
                            return None;
                        }
                    };
                )+
                Some(Libmpv { _lib: lib, $( $name, )+ })
            }
        }
    };
}

libmpv_symbols! {
    mpv_client_api_version: unsafe extern "C" fn() -> c_ulong,
    mpv_create: unsafe extern "C" fn() -> *mut mpv_handle,
    mpv_initialize: unsafe extern "C" fn(*mut mpv_handle) -> c_int,
    mpv_terminate_destroy: unsafe extern "C" fn(*mut mpv_handle),
    mpv_set_option_string: unsafe extern "C" fn(*mut mpv_handle, *const c_char, *const c_char) -> c_int,
    mpv_set_property_string: unsafe extern "C" fn(*mut mpv_handle, *const c_char, *const c_char) -> c_int,
    mpv_get_property_string: unsafe extern "C" fn(*mut mpv_handle, *const c_char) -> *mut c_char,
    mpv_get_property: unsafe extern "C" fn(*mut mpv_handle, *const c_char, c_int, *mut c_void) -> c_int,
    mpv_free: unsafe extern "C" fn(*mut c_void),
    mpv_command: unsafe extern "C" fn(*mut mpv_handle, *const *const c_char) -> c_int,
    mpv_observe_property: unsafe extern "C" fn(*mut mpv_handle, u64, *const c_char, c_int) -> c_int,
    mpv_wait_event: unsafe extern "C" fn(*mut mpv_handle, c_double) -> *mut mpv_event,
    mpv_wakeup: unsafe extern "C" fn(*mut mpv_handle),
    mpv_request_log_messages: unsafe extern "C" fn(*mut mpv_handle, *const c_char) -> c_int,
    mpv_error_string: unsafe extern "C" fn(c_int) -> *const c_char,
    mpv_stream_cb_add_ro: unsafe extern "C" fn(*mut mpv_handle, *const c_char, *mut c_void, mpv_stream_cb_open_ro_fn) -> c_int,
    mpv_render_context_create: unsafe extern "C" fn(*mut *mut mpv_render_context, *mut mpv_handle, *mut mpv_render_param) -> c_int,
    mpv_render_context_render: unsafe extern "C" fn(*mut mpv_render_context, *mut mpv_render_param) -> c_int,
    mpv_render_context_set_update_callback: unsafe extern "C" fn(*mut mpv_render_context, Option<mpv_render_update_fn>, *mut c_void),
    mpv_render_context_update: unsafe extern "C" fn(*mut mpv_render_context) -> u64,
    mpv_render_context_free: unsafe extern "C" fn(*mut mpv_render_context),
}

/// Whether a `mpv_client_api_version()` value (major << 16 | minor) is one this code supports: 2.0 and newer.
pub fn client_api_supported(version: u32) -> bool {
    version >= MIN_CLIENT_API
}

fn load() -> Option<Libmpv> {
    // mpv_create fails when LC_NUMERIC isn't "C", and GTK's setlocale call leaves the user's locale in place.
    // SAFETY: the argument is a NUL-terminated literal; this runs once before the first mpv_create.
    unsafe { libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr()) };
    for name in ["libmpv.so.2", "libmpv.so"] {
        // SAFETY: loading libmpv runs its initializers, which is what the app wants from the system's copy.
        let lib = match unsafe { Library::new(name) } {
            Ok(lib) => lib,
            Err(e) => {
                log::info!("libmpv: {name} did not load: {e}");
                continue;
            }
        };
        let mpv = Libmpv::from_library(lib)?;
        // SAFETY: the pointer was just resolved from the loaded library.
        let version = unsafe { (mpv.mpv_client_api_version)() } as u32;
        if !client_api_supported(version) {
            log::warn!("libmpv: client API {}.{} is older than 2.0", version >> 16, version & 0xffff);
            return None;
        }
        return Some(mpv);
    }
    None
}

/// The system's libmpv, loaded on first use. `None` when it is missing, too old or lacks a symbol.
pub fn libmpv() -> Option<&'static Libmpv> {
    static LIBMPV: OnceLock<Option<Libmpv>> = OnceLock::new();
    LIBMPV.get_or_init(load).as_ref()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_client_api_2_and_newer_only() {
        assert!(client_api_supported(2 << 16)); // 2.0
        assert!(client_api_supported((2 << 16) | 5)); // 2.5 (mpv 0.42 is 2.6)
        assert!(!client_api_supported((1 << 16) | 109));
    }

    #[test]
    fn struct_layouts_match_the_mpv_headers_on_64_bit() {
        use std::mem::size_of;
        assert_eq!(size_of::<mpv_event>(), 24); // int, int, uint64, pointer
        assert_eq!(size_of::<mpv_event_property>(), 24); // pointer, int (+4), pointer
        assert_eq!(size_of::<mpv_event_log_message>(), 32); // 3 pointers, int (+4)
        assert_eq!(size_of::<mpv_event_start_file>(), 8); // int64
        assert_eq!(size_of::<mpv_event_end_file>(), 32); // 2 ints, 2 int64s, int (+4)
        assert_eq!(size_of::<mpv_render_param>(), 16); // int (+4), pointer
        assert_eq!(size_of::<mpv_opengl_init_params>(), 16); // 2 pointers
        assert_eq!(size_of::<mpv_opengl_fbo>(), 16); // 4 ints
        assert_eq!(size_of::<mpv_stream_cb_info>(), 48); // cookie + read, seek, size, close, cancel
    }

    #[test]
    #[ignore = "needs a system libmpv"]
    fn loads_system_libmpv_and_creates_a_handle() {
        let lib = libmpv().expect("libmpv present");
        assert!(client_api_supported(unsafe { (lib.mpv_client_api_version)() } as u32));
        let h = unsafe { (lib.mpv_create)() };
        assert!(!h.is_null(), "mpv_create returned NULL (LC_NUMERIC?)");
        unsafe { (lib.mpv_terminate_destroy)(h) };
    }
}

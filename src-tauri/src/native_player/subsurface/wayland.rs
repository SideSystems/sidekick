//! The Wayland objects: a `wl_subsurface` below the toplevel's own `wl_surface`, on GTK's connection.

use std::ffi::c_void;

use wayland_backend::client::{Backend, ObjectId};
use wayland_client::globals::{registry_queue_init, GlobalListContents};
use wayland_client::protocol::{
    wl_compositor::WlCompositor, wl_region::WlRegion, wl_registry::WlRegistry, wl_subcompositor::WlSubcompositor,
    wl_subsurface::WlSubsurface, wl_surface::WlSurface,
};
use wayland_client::{delegate_noop, Connection, Dispatch, EventQueue, Proxy, QueueHandle};

pub struct State;

impl Dispatch<WlRegistry, GlobalListContents> for State {
    fn event(
        _: &mut Self,
        _: &WlRegistry,
        _: <WlRegistry as Proxy>::Event,
        _: &GlobalListContents,
        _: &Connection,
        _: &QueueHandle<Self>,
    ) {
    }
}
delegate_noop!(State: ignore WlCompositor);
delegate_noop!(State: ignore WlSubcompositor);
delegate_noop!(State: ignore WlSurface);
delegate_noop!(State: ignore WlSubsurface);
delegate_noop!(State: ignore WlRegion);

/// The subsurface and what keeps it alive. Main thread, except `surface`, which the render thread draws to.
pub struct Objects {
    pub conn: Connection,
    /// GTK's `wl_display`, alive for the process: the render thread's EGL display.
    pub display: *mut c_void,
    pub surface: WlSurface,
    subsurface: WlSubsurface,
    subcompositor: WlSubcompositor,
    /// The toplevel's `wl_surface` the subsurface hangs under now (GTK makes a new one each time the window shows).
    parent: *mut c_void,
    _region: WlRegion,
    queue: EventQueue<State>,
    position: Option<(i32, i32)>,
}

impl Objects {
    /// Creates the subsurface under `toplevel`'s surface. Main thread, the window realized.
    pub fn create(toplevel: &gtk::Window) -> Result<Self, String> {
        use glib::translate::ToGlibPtr;
        use gtk::prelude::WidgetExt;
        let gdk_window = toplevel.window().ok_or("the window is not realized")?;
        let display = gdk_window.display();
        let display_ptr: *mut gtk::gdk::ffi::GdkDisplay = display.to_glib_none().0;
        let window_ptr: *mut gtk::gdk::ffi::GdkWindow = gdk_window.to_glib_none().0;
        // SAFETY: live GDK Wayland objects (the backend checked the display type); GTK keeps the wl_display for the
        // process and the toplevel's wl_surface while the window is realized.
        let (wl_display, wl_surface) = unsafe {
            (
                gdk_wayland_sys::gdk_wayland_display_get_wl_display(display_ptr.cast()),
                gdk_wayland_sys::gdk_wayland_window_get_wl_surface(window_ptr.cast()),
            )
        };
        if wl_display.is_null() || wl_surface.is_null() {
            return Err("no Wayland display or surface".into());
        }
        let wl_surface: *mut c_void = wl_surface.cast();
        // SAFETY: GTK's wl_display, alive for the process; libwayland is shared (client_system).
        let backend = unsafe { Backend::from_foreign_display(wl_display.cast()) };
        let conn = Connection::from_backend(backend);
        let (globals, mut queue) = registry_queue_init::<State>(&conn).map_err(|e| format!("registry: {e}"))?;
        let qh = queue.handle();
        let compositor: WlCompositor = globals.bind(&qh, 1..=4, ()).map_err(|e| format!("wl_compositor: {e}"))?;
        let subcompositor: WlSubcompositor =
            globals.bind(&qh, 1..=1, ()).map_err(|e| format!("wl_subcompositor: {e}"))?;
        let surface = compositor.create_surface(&qh, ());
        let subsurface = attach(&conn, &qh, &subcompositor, &surface, wl_surface)?;
        // Clicks go to the window above it, never to the video.
        let region = compositor.create_region(&qh, ());
        surface.set_input_region(Some(&region));
        surface.commit();
        queue.roundtrip(&mut State).map_err(|e| format!("roundtrip: {e}"))?;
        Ok(Self {
            conn,
            display: wl_display,
            surface,
            subsurface,
            subcompositor,
            parent: wl_surface,
            _region: region,
            queue,
            position: None,
        })
    }

    /// Moves the subsurface (relative to the window's surface); applies on GTK's next commit of the window.
    pub fn set_position(&mut self, pos: (i32, i32)) {
        if self.position != Some(pos) {
            self.subsurface.set_position(pos.0, pos.1);
            self.position = Some(pos);
        }
        // Events for our objects (surface enter/leave) are not needed; keep the queue from growing.
        let _ = self.queue.dispatch_pending(&mut State);
        let _ = self.conn.flush();
    }

    /// Hangs the subsurface under `toplevel`'s current `wl_surface` if GTK replaced it (the window was hidden and
    /// shown again: GTK3 destroys the surface on hide). The render thread keeps drawing into the same child surface.
    /// Main thread.
    pub fn reparent(&mut self, toplevel: &gtk::Window) -> Result<(), String> {
        use glib::translate::ToGlibPtr;
        use gtk::prelude::WidgetExt;
        let gdk_window = toplevel.window().ok_or("the window is not realized")?;
        let window_ptr: *mut gtk::gdk::ffi::GdkWindow = gdk_window.to_glib_none().0;
        // SAFETY: the toplevel's live GDK Wayland window.
        let parent: *mut c_void = unsafe { gdk_wayland_sys::gdk_wayland_window_get_wl_surface(window_ptr.cast()) }.cast();
        if parent.is_null() {
            return Err("the window has no surface".into());
        }
        if parent == self.parent {
            return Ok(());
        }
        // The old parent is gone, so the old wl_subsurface is inert; the child surface may take the role again.
        self.subsurface.destroy();
        let qh = self.queue.handle();
        self.subsurface = attach(&self.conn, &qh, &self.subcompositor, &self.surface, parent)?;
        self.parent = parent;
        self.position = None;
        let _ = self.conn.flush();
        log::info!("native player: the video subsurface moved to the window's new surface");
        Ok(())
    }

    /// Destroys the subsurface and its surface. After the render thread has stopped.
    pub fn destroy(self) {
        self.subsurface.destroy();
        self.subcompositor.destroy();
        self.surface.destroy();
        let _ = self.conn.flush();
    }
}

/// A `wl_subsurface` for `surface` below `parent` (GTK's live `wl_surface` of the toplevel), desynchronized.
fn attach(
    conn: &Connection,
    qh: &QueueHandle<State>,
    subcompositor: &WlSubcompositor,
    surface: &WlSurface,
    parent: *mut c_void,
) -> Result<WlSubsurface, String> {
    // SAFETY: GTK's live wl_surface for this window.
    let parent_id = unsafe { ObjectId::from_ptr(WlSurface::interface(), parent.cast()) }
        .map_err(|e| format!("parent surface: {e}"))?;
    let parent = WlSurface::from_id(conn, parent_id).map_err(|e| format!("parent surface: {e}"))?;
    let subsurface = subcompositor.get_subsurface(surface, &parent, qh, ());
    subsurface.place_below(&parent);
    subsurface.set_desync();
    Ok(subsurface)
}

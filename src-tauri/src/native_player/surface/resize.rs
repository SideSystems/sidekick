//! Dragging the edges of the frameless window, with the WebView inside the overlay.

use std::cell::Cell;
use std::rc::Rc;

use gtk::prelude::*;

use super::edges::{resize_edge, ResizeEdge};

const BORDERLESS_RESIZE_INSET: i32 = 5;

impl ResizeEdge {
    fn to_gtk_edge(self) -> gtk::gdk::WindowEdge {
        use gtk::gdk::WindowEdge;
        match self {
            Self::North => WindowEdge::North,
            Self::South => WindowEdge::South,
            Self::East => WindowEdge::East,
            Self::West => WindowEdge::West,
            Self::NorthWest => WindowEdge::NorthWest,
            Self::NorthEast => WindowEdge::NorthEast,
            Self::SouthWest => WindowEdge::SouthWest,
            Self::SouthEast => WindowEdge::SouthEast,
        }
    }

    fn cursor_name(self) -> &'static str {
        match self {
            Self::North => "n-resize",
            Self::South => "s-resize",
            Self::East => "e-resize",
            Self::West => "w-resize",
            Self::NorthWest => "nw-resize",
            Self::NorthEast => "ne-resize",
            Self::SouthWest => "sw-resize",
            Self::SouthEast => "se-resize",
        }
    }

    fn cursor_type(self) -> gtk::gdk::CursorType {
        use gtk::gdk::CursorType;
        match self {
            Self::North => CursorType::TopSide,
            Self::South => CursorType::BottomSide,
            Self::East => CursorType::RightSide,
            Self::West => CursorType::LeftSide,
            Self::NorthWest => CursorType::TopLeftCorner,
            Self::NorthEast => CursorType::TopRightCorner,
            Self::SouthWest => CursorType::BottomLeftCorner,
            Self::SouthEast => CursorType::BottomRightCorner,
        }
    }
}

fn resizable_toplevel(webview: &webkit2gtk::WebView) -> Option<gtk::Window> {
    let window = webview.toplevel()?.downcast::<gtk::Window>().ok()?;
    if window.is_decorated() || !window.is_resizable() || window.is_maximized() {
        return None;
    }
    if window.window().is_some_and(|w| {
        w.state()
            .intersects(gtk::gdk::WindowState::MAXIMIZED | gtk::gdk::WindowState::FULLSCREEN)
    }) {
        return None;
    }
    Some(window)
}

fn hit_test_gdk_window(win: &gtk::gdk::Window, x: f64, y: f64) -> Option<ResizeEdge> {
    let border = f64::from(win.scale_factor().max(1) * BORDERLESS_RESIZE_INSET);
    resize_edge(f64::from(win.width()), f64::from(win.height()), x, y, border)
}

/// Restores frameless edge/corner dragging after the WebView is reparented into `GtkOverlay`.
pub(super) fn attach_borderless_resize(webview: &webkit2gtk::WebView) {
    use gtk::gdk::{Cursor, EventMask};
    use gtk::glib::Propagation;

    webview.add_events(
        EventMask::POINTER_MOTION_MASK
            | EventMask::BUTTON1_MOTION_MASK
            | EventMask::BUTTON_PRESS_MASK
            | EventMask::TOUCH_MASK
            | EventMask::LEAVE_NOTIFY_MASK,
    );

    let cursor_overridden = Rc::new(Cell::new(false));
    let overridden_motion = cursor_overridden.clone();
    webview.connect_motion_notify_event(move |webview, event| {
        let Some(wv_win) = webview.window() else {
            return Propagation::Proceed;
        };
        if resizable_toplevel(webview).is_none() {
            if overridden_motion.replace(false) {
                wv_win.set_cursor(None);
            }
            return Propagation::Proceed;
        }
        let (x, y) = event.position();
        let Some(edge) = hit_test_gdk_window(&wv_win, x, y) else {
            if overridden_motion.replace(false) {
                wv_win.set_cursor(None);
            }
            return Propagation::Proceed;
        };
        let display = wv_win.display();
        let cursor = Cursor::from_name(&display, edge.cursor_name())
            .or_else(|| Cursor::for_display(&display, edge.cursor_type()));
        wv_win.set_cursor(cursor.as_ref());
        overridden_motion.set(true);
        Propagation::Stop
    });

    webview.connect_leave_notify_event(move |webview, _| {
        if cursor_overridden.replace(false) {
            if let Some(wv_win) = webview.window() {
                wv_win.set_cursor(None);
            }
        }
        Propagation::Proceed
    });

    webview.connect_button_press_event(move |webview, event| {
        if event.button() != 1 {
            return Propagation::Proceed;
        }
        let Some(gdk_win) = resizable_toplevel(webview).and_then(|w| w.window()) else {
            return Propagation::Proceed;
        };
        let (root_x, root_y) = event.root();
        let (win_x, win_y) = gdk_win.position();
        let Some(edge) = hit_test_gdk_window(&gdk_win, root_x - f64::from(win_x), root_y - f64::from(win_y))
        else {
            return Propagation::Proceed;
        };
        gdk_win.begin_resize_drag(edge.to_gtk_edge(), 1, root_x as i32, root_y as i32, event.time());
        Propagation::Stop
    });

    webview.connect_touch_event(move |webview, event| {
        let Some(gdk_win) = resizable_toplevel(webview).and_then(|w| w.window()) else {
            return Propagation::Proceed;
        };
        let Some((root_x, root_y)) = event.root_coords() else {
            return Propagation::Proceed;
        };
        let Some(device) = event.device() else {
            return Propagation::Proceed;
        };
        let (win_x, win_y) = gdk_win.position();
        let Some(edge) = hit_test_gdk_window(&gdk_win, root_x - f64::from(win_x), root_y - f64::from(win_y))
        else {
            return Propagation::Proceed;
        };
        gdk_win.begin_resize_drag_for_device(
            edge.to_gtk_edge(),
            &device,
            0,
            root_x as i32,
            root_y as i32,
            event.time(),
        );
        Propagation::Proceed
    });
}

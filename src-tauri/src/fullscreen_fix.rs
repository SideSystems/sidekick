//! Windows: the main window has no frame, and tao fits a maximised frameless window to the work area (the screen minus
//! the taskbar) in WM_NCCALCSIZE without checking whether the window is fullscreen. A window maximised and then taken
//! fullscreen keeps a strip the height of the taskbar at the bottom.
//!
//! This hooks the window ahead of tao: when the window is fullscreen (exactly its monitor, without the resize frame tao
//! takes off in fullscreen) the whole window becomes the client area, and tao never sees the message. Everything else,
//! including the maximised fit, is left to tao.

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONULL};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{GetWindowLongW, GWL_STYLE, NCCALCSIZE_PARAMS, WM_NCCALCSIZE, WS_THICKFRAME};

const SUBCLASS_ID: usize = 0x0051_DEF5;

/// Asks Windows 11 for its rounded window corners, whatever frame the window has at the moment. Windows squares them itself while
/// the window is maximised; Windows 10 does not know the setting and keeps square ones.
pub fn round_corners(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else { return };
    let round = DWMWCP_ROUND;
    unsafe {
        let _ = DwmSetWindowAttribute(
            HWND(hwnd.0 as _),
            DWMWA_WINDOW_CORNER_PREFERENCE,
            std::ptr::from_ref(&round).cast(),
            std::mem::size_of_val(&round) as u32,
        );
    }
}

/// Installs the hook on the main window. Failing to is harmless: fullscreen then keeps tao's behaviour.
pub fn install(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else { return };
    // tauri's HWND may come from another `windows` version; the handle itself is the same pointer.
    let hwnd = HWND(hwnd.0 as _);
    unsafe {
        if !SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0).as_bool() {
            log::warn!("fullscreen fix: could not hook the main window");
        }
    }
}

fn same(a: &RECT, b: &RECT) -> bool {
    a.left == b.left && a.top == b.top && a.right == b.right && a.bottom == b.bottom
}

unsafe extern "system" fn subclass_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
    if msg == WM_NCCALCSIZE && wparam.0 != 0 {
        let params = &*(lparam.0 as *const NCCALCSIZE_PARAMS);
        let proposed = params.rgrc[0];
        // tao drops the resize frame in fullscreen; a maximised (not fullscreen) window keeps it.
        let framed = GetWindowLongW(hwnd, GWL_STYLE) as u32 & WS_THICKFRAME.0 != 0;
        if !framed {
            let monitor = MonitorFromRect(&proposed, MONITOR_DEFAULTTONULL);
            let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
            if !monitor.is_invalid() && GetMonitorInfoW(monitor, &mut info).as_bool() && same(&proposed, &info.rcMonitor) {
                // The proposed rect stays the client area: all of the monitor.
                return LRESULT(0);
            }
        }
    }
    DefSubclassProc(hwnd, msg, wparam, lparam)
}

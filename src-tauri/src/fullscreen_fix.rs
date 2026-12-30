//! Windows: the main window has no frame, and tao fits a maximised frameless window to the work area (the screen minus
//! the taskbar) in WM_NCCALCSIZE without checking whether the window is fullscreen. A window maximised and then taken
//! fullscreen keeps a strip the height of the taskbar at the bottom.
//!
//! This hooks the window ahead of tao: when the window is fullscreen (exactly its monitor) the whole window becomes the
//! client area, and tao never sees the message. Everything else, including the maximised fit, is left to tao.
//!
//! The hook also squares the window's corners in fullscreen: with rounded ones Windows draws a thin grey line around the screen.

use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DWMWCP_ROUND};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONULL};
use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{GetWindowRect, NCCALCSIZE_PARAMS, WM_NCCALCSIZE, WM_WINDOWPOSCHANGED};

const SUBCLASS_ID: usize = 0x0051_DEF5;

/// Asks Windows 11 for its rounded window corners, whatever frame the window has at the moment, and for square ones in fullscreen.
/// Windows squares them itself while the window is maximised; Windows 10 does not know the setting and keeps square ones.
pub fn round_corners(window: &tauri::WebviewWindow) {
    let Ok(hwnd) = window.hwnd() else { return };
    unsafe { update_corners(HWND(hwnd.0 as _)) }
}

unsafe fn update_corners(hwnd: HWND) {
    let mut rect = RECT::default();
    let fullscreen = GetWindowRect(hwnd, &mut rect).is_ok() && is_fullscreen(&rect);
    let corners = if fullscreen { DWMWCP_DONOTROUND } else { DWMWCP_ROUND };
    let _ = DwmSetWindowAttribute(
        hwnd,
        DWMWA_WINDOW_CORNER_PREFERENCE,
        std::ptr::from_ref(&corners).cast(),
        std::mem::size_of_val(&corners) as u32,
    );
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

/// Whether a window placed at `rect` is fullscreen: exactly its monitor. The style does not tell, the window can keep its resize
/// frame in fullscreen. A maximised window does not match, its rect reaches past the work area by that frame.
unsafe fn is_fullscreen(rect: &RECT) -> bool {
    let monitor = MonitorFromRect(rect, MONITOR_DEFAULTTONULL);
    let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
    !monitor.is_invalid() && GetMonitorInfoW(monitor, &mut info).as_bool() && same(rect, &info.rcMonitor)
}

unsafe extern "system" fn subclass_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
    if msg == WM_NCCALCSIZE && wparam.0 != 0 {
        let params = &*(lparam.0 as *const NCCALCSIZE_PARAMS);
        if is_fullscreen(&params.rgrc[0]) {
            // The proposed rect stays the client area: all of the monitor.
            return LRESULT(0);
        }
    }
    let result = DefSubclassProc(hwnd, msg, wparam, lparam);
    // Sent for the frame change as well as the resize, so it covers both ways in and out of fullscreen.
    if msg == WM_WINDOWPOSCHANGED {
        update_corners(hwnd);
    }
    result
}

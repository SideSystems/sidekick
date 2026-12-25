//! What the user's computer is, for the diagnostics report: what a reporter would otherwise be asked for.

use tauri::{AppHandle, Runtime};

use crate::{browser, detailed_log};

/// Environment variables that change how the app draws and plays. Only these are reported: the rest is the user's own.
const ENV_PREFIXES: [&str; 5] = ["WEBKIT_", "MESA_", "LIBGL_", "__NV_", "__GLX_"];
const ENV_NAMES: [&str; 12] = [
    "GDK_BACKEND",
    "GDK_GL",
    "GDK_DEBUG",
    "GDK_SCALE",
    "GDK_DPI_SCALE",
    "GSK_RENDERER",
    "GTK_THEME",
    "GST_DEBUG",
    "GST_PLUGIN_FEATURE_RANK",
    "SIDEKICK_SUBSURFACE",
    "SIDEKICK_PERF_LOG",
    "SIDEKICK_DETAILED_LOG",
];

fn relevant_env(vars: impl IntoIterator<Item = (String, String)>) -> Vec<String> {
    let mut listed: Vec<String> = vars
        .into_iter()
        .filter(|(name, _)| ENV_NAMES.contains(&name.as_str()) || ENV_PREFIXES.iter().any(|p| name.starts_with(p)))
        .map(|(name, value)| format!("{name}={value}"))
        .collect();
    listed.sort();
    listed
}

/// `PRETTY_NAME` in `/etc/os-release`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn os_name(os_release: &str) -> Option<String> {
    os_release.lines().find_map(|line| Some(line.strip_prefix("PRETTY_NAME=")?.trim().trim_matches('"').to_owned()))
}

/// The first `model name` in `/proc/cpuinfo`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn cpu_name(cpuinfo: &str) -> Option<String> {
    cpuinfo.lines().find_map(|line| Some(line.strip_prefix("model name")?.split_once(':')?.1.trim().to_owned()))
}

/// `MemTotal` in `/proc/meminfo`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn memory_gib(meminfo: &str) -> Option<String> {
    let kib: f64 = meminfo.lines().find_map(|line| line.strip_prefix("MemTotal:")?.split_whitespace().next()?.parse().ok())?;
    Some(format!("{:.1} GiB", kib / 1024.0 / 1024.0))
}

/// A graphics card from its sysfs IDs. The IDs name the exact model, which sysfs has no text for.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn gpu_line(vendor: &str, device: &str, driver: Option<&str>) -> String {
    let id = |hex: &str| hex.trim().trim_start_matches("0x").to_owned();
    format!("{} [{}:{}], driver {}", browser::vendor_name(vendor), id(vendor), id(device), driver.unwrap_or("unknown"))
}

/// The version from `reg query` of the `CurrentVersion` key.
#[cfg_attr(not(windows), allow(dead_code))]
fn windows_version(reg: &str) -> Option<String> {
    let value = |name: &str| {
        reg.lines().find_map(|line| {
            let mut words = line.split_whitespace();
            (words.next() == Some(name)).then(|| words.nth(1))?
        })
    };
    let build = value("CurrentBuild")?;
    let revision = value("UBR").and_then(|hex| u32::from_str_radix(hex.trim_start_matches("0x"), 16).ok()).unwrap_or(0);
    let name = value("DisplayVersion").map(|v| format!("{v}, ")).unwrap_or_default();
    Some(format!("{name}build {build}.{revision}"))
}

/// The program that knows the version of the desktop `XDG_CURRENT_DESKTOP` names.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn version_program(desktop: &str) -> Option<&'static str> {
    desktop.split(':').find_map(|name| match name.trim_start_matches("X-").to_ascii_lowercase().as_str() {
        "kde" => Some("plasmashell"),
        "gnome" => Some("gnome-shell"),
        "cinnamon" => Some("cinnamon"),
        "mate" => Some("mate-session"),
        "xfce" => Some("xfce4-session"),
        "hyprland" => Some("Hyprland"),
        "sway" => Some("sway"),
        _ => None,
    })
}

/// The first line `program arg` prints, if it does so within `patience`.
#[cfg(target_os = "linux")]
fn first_line(program: &str, arg: &str, patience: std::time::Duration) -> Option<String> {
    use std::io::Read;
    use std::process::Stdio;
    let mut child =
        crate::host_env::command(program).arg(arg).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let start = std::time::Instant::now();
    while !matches!(child.try_wait(), Ok(Some(_))) {
        if start.elapsed() >= patience {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    let mut text = String::new();
    child.stdout.take()?.take(4096).read_to_string(&mut text).ok()?;
    text.lines().map(str::trim).find(|line| !line.is_empty()).map(str::to_owned)
}

/// The desktop's name and version, asked for once.
#[cfg(target_os = "linux")]
pub fn desktop_version() -> Option<&'static str> {
    static VERSION: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    let ask = || first_line(version_program(&std::env::var("XDG_CURRENT_DESKTOP").ok()?)?, "--version", std::time::Duration::from_secs(1));
    VERSION.get_or_init(ask).as_deref()
}

/// `millihertz` is 0 when the system does not know it.
fn monitor_line(width: u32, height: u32, scale: f64, millihertz: Option<i32>) -> String {
    let rate = millihertz.filter(|r| *r > 0).map(|r| format!(", {:.0} Hz", f64::from(r) / 1000.0)).unwrap_or_default();
    format!("monitor: {width}x{height}, scale {scale}{rate}")
}

/// GDK's monitors, which have a refresh rate. `None` off the main thread.
#[cfg(target_os = "linux")]
fn gdk_monitors() -> Option<Vec<String>> {
    use gtk::gdk::prelude::MonitorExt;
    let display = gtk::is_initialized_main_thread().then(gtk::gdk::Display::default).flatten()?;
    let line = |monitor: gtk::gdk::Monitor| {
        let (size, scale) = (monitor.geometry(), monitor.scale_factor());
        let px = |logical: i32| (logical * scale).max(0) as u32;
        monitor_line(px(size.width()), px(size.height()), f64::from(scale), Some(monitor.refresh_rate()))
    };
    Some((0..display.n_monitors()).filter_map(|i| display.monitor(i)).map(line).collect())
}

#[cfg(not(target_os = "linux"))]
fn gdk_monitors() -> Option<Vec<String>> {
    None
}

#[cfg(target_os = "linux")]
fn platform_lines() -> Vec<String> {
    use std::fs::read_to_string;
    let read = |path: &str| read_to_string(path).unwrap_or_default();
    let env = |name: &str| std::env::var(name).unwrap_or_else(|_| "unknown".into());

    let os = os_name(&read("/etc/os-release")).unwrap_or_else(|| "unknown".into());
    let mut lines = vec![format!("system: {os}, kernel {}", read("/proc/sys/kernel/osrelease").trim())];
    // GDK can only be asked on the main thread.
    let display = gtk::is_initialized_main_thread().then(gtk::gdk::Display::default).flatten();
    lines.push(format!(
        "desktop: {}, session {}, display {}",
        env("XDG_CURRENT_DESKTOP"),
        env("XDG_SESSION_TYPE"),
        display.map_or("unknown", |d| glib::prelude::ObjectExt::type_(&d).name())
    ));
    lines.push(format!("package: {}", if crate::host_env::appdir_from_env().is_some() { "AppImage" } else { "other" }));
    lines.extend(cpu_name(&read("/proc/cpuinfo")).map(|cpu| format!("cpu: {cpu}")));
    lines.extend(memory_gib(&read("/proc/meminfo")).map(|memory| format!("memory: {memory}")));
    lines.extend(browser::drm_cards().into_iter().filter_map(|card| {
        let device = card.join("device");
        let vendor = read_to_string(device.join("vendor")).ok()?;
        let id = read_to_string(device.join("device")).ok()?;
        let driver = std::fs::read_link(device.join("driver")).ok();
        let driver = driver.as_deref().and_then(|link| link.file_name()?.to_str());
        Some(format!("gpu: {}", gpu_line(&vendor, &id, driver)))
    }));
    lines.push(format!(
        "libraries: GTK {}.{}.{}, libmpv {}",
        gtk::major_version(),
        gtk::minor_version(),
        gtk::micro_version(),
        if crate::native_player::libmpv_loaded() { "available" } else { "unavailable" }
    ));
    lines
}

#[cfg(windows)]
fn platform_lines() -> Vec<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("reg")
        .args(["query", r"HKLM\SOFTWARE\Microsoft\Windows NT\CurrentVersion"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();
    let version = output.ok().and_then(|out| windows_version(&String::from_utf8_lossy(&out.stdout)));
    let mut lines = vec![format!("system: Windows {}", version.as_deref().unwrap_or("unknown"))];
    lines.extend(std::env::var("PROCESSOR_IDENTIFIER").ok().map(|cpu| format!("cpu: {cpu}")));
    lines.push(format!("gpu: {}", browser::gpu_summary()));
    lines
}

#[cfg(not(any(windows, target_os = "linux")))]
fn platform_lines() -> Vec<String> {
    let output = std::process::Command::new("sw_vers").arg("-productVersion").output();
    let version = output.map(|out| String::from_utf8_lossy(&out.stdout).trim().to_owned()).unwrap_or_default();
    vec![format!("system: macOS {version}")]
}

/// The computer and the app's settings, one `name: value` per line. What cannot be read is left out or "unknown".
pub fn lines<R: Runtime>(app: &AppHandle<R>) -> Vec<String> {
    let mut lines = platform_lines();
    lines.extend(gdk_monitors().unwrap_or_else(|| {
        let monitors = app.available_monitors().unwrap_or_default();
        monitors.iter().map(|m| monitor_line(m.size().width, m.size().height, m.scale_factor(), None)).collect()
    }));
    lines.push(format!("webview: {}", tauri::webview_version().unwrap_or_else(|e| format!("unknown ({e})"))));
    lines.push(format!("settings: {}", browser::settings_summary()));
    let switch = |on: bool| if on { "on" } else { "off" };
    lines.push(format!("detailed logging: {} (at start: {})", switch(detailed_log::on()), switch(detailed_log::at_start())));
    let lossy = |s: std::ffi::OsString| s.to_string_lossy().into_owned();
    let env = relevant_env(std::env::vars_os().map(|(name, value)| (lossy(name), lossy(value))));
    lines.push(format!("env: {}", if env.is_empty() { "none".into() } else { env.join(" ") }));
    lines
}

/// `lines` for the report, with what takes a moment to find out.
pub fn report<R: Runtime>(app: &AppHandle<R>) -> Vec<String> {
    #[allow(unused_mut)]
    let mut lines = lines(app);
    #[cfg(target_os = "linux")]
    lines.extend(desktop_version().map(|version| format!("desktop version: {version}")));
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_distribution_cpu_and_memory() {
        assert_eq!(os_name("NAME=\"Linux Mint\"\nPRETTY_NAME=\"Linux Mint 22.3\"\n").as_deref(), Some("Linux Mint 22.3"));
        assert_eq!(
            cpu_name("processor\t: 0\nmodel name\t: Intel(R) Core(TM) i5-6200U\n").as_deref(),
            Some("Intel(R) Core(TM) i5-6200U")
        );
        assert_eq!(memory_gib("MemTotal:        8052340 kB\n").as_deref(), Some("7.7 GiB"));
        assert_eq!(os_name(""), None);
    }

    #[test]
    fn names_the_exact_card_and_its_driver() {
        assert_eq!(gpu_line("0x8086\n", "0x1916\n", Some("i915")), "Intel [8086:1916], driver i915");
        assert_eq!(gpu_line("0x10de", "0x2c02", None), "NVIDIA [10de:2c02], driver unknown");
    }

    #[test]
    fn reads_the_windows_version() {
        let reg = "    DisplayVersion    REG_SZ    24H2\r\n    CurrentBuild    REG_SZ    26100\r\n    UBR    REG_DWORD    0x1f4\r\n";
        assert_eq!(windows_version(reg).as_deref(), Some("24H2, build 26100.500"));
    }

    #[test]
    fn reports_only_listed_variables() {
        let env = [("GDK_GL", "disable"), ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"), ("AWS_SECRET", "x"), ("SIDEKICK_CHANNEL", "x")];
        let vars = env.map(|(k, v)| (k.to_owned(), v.to_owned()));
        assert_eq!(relevant_env(vars), ["GDK_GL=disable", "WEBKIT_DISABLE_DMABUF_RENDERER=1"]);
    }

    #[test]
    fn knows_whom_to_ask_for_the_desktop_version() {
        assert_eq!(version_program("X-Cinnamon"), Some("cinnamon"));
        assert_eq!(version_program("KDE"), Some("plasmashell"));
        assert_eq!(version_program("ubuntu:GNOME"), Some("gnome-shell"));
        assert_eq!(version_program("something-else"), None);
    }

    #[test]
    fn describes_a_monitor_with_its_refresh_rate() {
        assert_eq!(monitor_line(5120, 1440, 1.0, Some(239_761)), "monitor: 5120x1440, scale 1, 240 Hz");
        assert_eq!(monitor_line(1920, 1080, 1.25, None), "monitor: 1920x1080, scale 1.25");
        assert_eq!(monitor_line(1920, 1080, 1.0, Some(0)), "monitor: 1920x1080, scale 1");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_program_that_does_not_answer_is_given_up() {
        let t = std::time::Instant::now();
        assert_eq!(first_line("sleep", "5", std::time::Duration::from_millis(200)), None);
        assert!(t.elapsed() < std::time::Duration::from_secs(2));
        assert_eq!(first_line("echo", "plasmashell 6.8.4", std::time::Duration::from_secs(2)).as_deref(), Some("plasmashell 6.8.4"));
        assert_eq!(first_line("no-such-program", "x", std::time::Duration::from_secs(2)), None);
    }
}

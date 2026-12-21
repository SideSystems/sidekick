//! The environment for programs the app starts (the sign-in browser, `xdg-open`).
//!
//! The AppImage's AppRun points `LD_LIBRARY_PATH`, `PATH`, the GTK/GStreamer/GIO
//! module paths and more into the mounted image, so the bundled libraries win over
//! the host's. A host program started with that environment loads them too and
//! crashes: host `/bin/sh` fails on the bundled `libreadline`, and both Firefox and
//! `xdg-open` are shell scripts. So every program the app starts gets the
//! environment the user's session had before AppRun changed it.

use std::ffi::{OsStr, OsString};
use std::io;
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// Set by AppRun (or our AppImage GStreamer cache setup) and meaningless (or harmful) to any other program.
const APPIMAGE_ONLY: [&str; 7] = [
    "APPDIR",
    "APPIMAGE",
    "ARGV0",
    "OWD",
    "GST_REGISTRY_1_0",
    "GST_REGISTRY_REUSE_PLUGIN_SCANNER",
    "PYTHONDONTWRITEBYTECODE",
];

/// Lists the graphics variables the app set for its own WebView (see `browser.rs`). They tune WebKitGTK for this app
/// and must not reach other programs.
const SET_ENV_MARKER: &str = "SIDEKICK_SET_ENV";

/// `vars` as the host session had them. `appdir` is the mounted AppImage, `None` when the app does not run from one
/// (then nothing was changed and `vars` comes back as it is).
pub fn host_env(vars: impl IntoIterator<Item = (OsString, OsString)>, appdir: Option<&Path>) -> Vec<(OsString, OsString)> {
    let vars: Vec<(OsString, OsString)> = vars.into_iter().collect();
    let Some(appdir) = appdir else { return vars };
    // The names are ASCII, so a lossy read loses nothing that matters.
    let set_by_app: Vec<String> = vars
        .iter()
        .find(|(name, _)| name == SET_ENV_MARKER)
        .map(|(_, list)| list.to_string_lossy().split(',').map(str::trim).filter(|n| !n.is_empty()).map(String::from).collect())
        .unwrap_or_default();
    let appdir_bytes = appdir.as_os_str().as_bytes();
    vars.into_iter()
        .filter_map(|(name, value)| {
            let dropped = APPIMAGE_ONLY.iter().any(|n| name == *n)
                || name == SET_ENV_MARKER
                || set_by_app.iter().any(|n| name == n.as_str());
            if dropped {
                return None;
            }
            if !contains(value.as_bytes(), appdir_bytes) {
                return Some((name, value));
            }
            // A path list (or a single path) with the image's entries prepended: keep the host's, in order.
            let kept: Vec<&[u8]> = value
                .as_bytes()
                .split(|b| *b == b':')
                .filter(|entry| !entry.is_empty() && !Path::new(OsStr::from_bytes(entry)).starts_with(appdir))
                .collect();
            (!kept.is_empty()).then(|| (name, OsString::from_vec(kept.join(&b':'))))
        })
        .collect()
}

fn contains(haystack: &[u8], needle: &[u8]) -> bool {
    !needle.is_empty() && haystack.windows(needle.len()).any(|w| w == needle)
}

/// A `Command` for `program` with the host environment instead of this process's.
pub fn command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    command.env_clear().envs(host_env(std::env::vars_os(), appdir_from_env().as_deref()));
    command
}

/// Opens `target` (a URL or a path) in the user's default application, the way `tauri-plugin-opener` does but with the
/// host environment. Returns once `xdg-open` started; a thread reaps it so it leaves no zombie behind.
pub fn xdg_open(target: &OsStr) -> io::Result<()> {
    let mut child = command("xdg-open").arg(target).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
    std::thread::spawn(move || {
        if let Err(e) = child.wait() {
            log::warn!("could not wait for xdg-open: {e}");
        }
    });
    Ok(())
}

/// The mounted AppImage. `APPDIR` alone is not enough: other tools set it too, and only AppRun sets `APPIMAGE` with it.
pub(crate) fn appdir_from_env() -> Option<PathBuf> {
    std::env::var_os("APPIMAGE")?;
    std::env::var_os("APPDIR").filter(|dir| !dir.is_empty()).map(PathBuf::from)
}

#[cfg(test)]
mod tests {
    use super::*;

    const APPDIR: &str = "/tmp/.mount_SideKiX";

    fn vars(list: &[(&str, &str)]) -> Vec<(OsString, OsString)> {
        list.iter().map(|(k, v)| (OsString::from(k), OsString::from(v))).collect()
    }

    fn get<'a>(env: &'a [(OsString, OsString)], name: &str) -> Option<&'a str> {
        env.iter().find(|(k, _)| k == name).map(|(_, v)| v.to_str().unwrap())
    }

    /// What AppRun exports, on top of a few of the user's own variables.
    fn appimage_env() -> Vec<(OsString, OsString)> {
        vars(&[
            ("HOME", "/home/u"),
            ("WAYLAND_DISPLAY", "wayland-0"),
            ("GTK_THEME", "Adwaita:dark"),
            ("DBUS_SESSION_BUS_ADDRESS", "unix:path=/run/user/1000/bus"),
            ("LD_LIBRARY_PATH", "/tmp/.mount_SideKiX/usr/lib/:/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/:"),
            ("PATH", "/tmp/.mount_SideKiX/usr/bin/:/tmp/.mount_SideKiX/usr/sbin/::/usr/local/bin:/usr/bin:/home/u/.local/bin"),
            ("XDG_DATA_DIRS", "/tmp/.mount_SideKiX/usr/share/:/home/u/.local/share/flatpak/exports/share:/usr/local/share:/usr/share"),
            ("GDK_PIXBUF_MODULE_FILE", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gdk-pixbuf-2.0/2.10.0/loaders.cache"),
            ("GTK_DATA_PREFIX", "/tmp/.mount_SideKiX"),
            ("GTK_EXE_PREFIX", "/tmp/.mount_SideKiX/usr"),
            ("GTK_PATH", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gtk-3.0"),
            ("GTK_IM_MODULE_FILE", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gtk-3.0/3.0.0/immodules.cache"),
            ("GIO_MODULE_DIR", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gio/modules"),
            ("GSETTINGS_SCHEMA_DIR", "/tmp/.mount_SideKiX/usr/share/glib-2.0/schemas/"),
            ("GST_PLUGIN_SYSTEM_PATH_1_0", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gstreamer-1.0"),
            ("GST_PLUGIN_PATH_1_0", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gstreamer-1.0"),
            ("GST_PLUGIN_SCANNER_1_0", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-plugin-scanner"),
            ("GST_PTP_HELPER_1_0", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gstreamer1.0/gstreamer-1.0/gst-ptp-helper"),
            ("GST_PLUGIN_SYSTEM_PATH", "/tmp/.mount_SideKiX/usr/lib/x86_64-linux-gnu/gstreamer-1.0"),
            ("PYTHONHOME", "/tmp/.mount_SideKiX/usr/"),
            ("PYTHONPATH", "/tmp/.mount_SideKiX/usr/share/pyshared/:/tmp/.mount_SideKiX/usr/lib/python3/dist-packages"),
            ("PERLLIB", "/tmp/.mount_SideKiX/usr/share/perl5/:/tmp/.mount_SideKiX/usr/lib/perl5/"),
            ("QT_PLUGIN_PATH", "/tmp/.mount_SideKiX/usr/lib/qt4/plugins/:/tmp/.mount_SideKiX/usr/lib/qt5/plugins/"),
            ("APPDIR", "/tmp/.mount_SideKiX"),
            ("APPIMAGE", "/home/u/Apps/SideKick_0.7.1_amd64.AppImage"),
            ("ARGV0", "./SideKick_0.7.1_amd64.AppImage"),
            ("OWD", "/home/u/Apps"),
            ("GST_REGISTRY_REUSE_PLUGIN_SCANNER", "no"),
            ("PYTHONDONTWRITEBYTECODE", "1"),
        ])
    }

    #[test]
    fn removes_everything_the_appimage_set_and_keeps_the_rest() {
        let env = host_env(appimage_env(), Some(Path::new(APPDIR)));
        let names: Vec<&str> = env.iter().map(|(k, _)| k.to_str().unwrap()).collect();
        assert_eq!(names, ["HOME", "WAYLAND_DISPLAY", "GTK_THEME", "DBUS_SESSION_BUS_ADDRESS", "PATH", "XDG_DATA_DIRS"]);
        assert_eq!(get(&env, "PATH"), Some("/usr/local/bin:/usr/bin:/home/u/.local/bin"));
        assert_eq!(get(&env, "XDG_DATA_DIRS"), Some("/home/u/.local/share/flatpak/exports/share:/usr/local/share:/usr/share"));
        assert_eq!(get(&env, "HOME"), Some("/home/u"));
        assert_eq!(get(&env, "WAYLAND_DISPLAY"), Some("wayland-0"));
        assert_eq!(get(&env, "GTK_THEME"), Some("Adwaita:dark"));
        assert_eq!(get(&env, "DBUS_SESSION_BUS_ADDRESS"), Some("unix:path=/run/user/1000/bus"));
    }

    #[test]
    fn outside_an_appimage_the_environment_is_unchanged() {
        let env = appimage_env();
        assert_eq!(host_env(env.clone(), None), env);
    }

    #[test]
    fn drops_the_apps_own_graphics_variables() {
        let env = vars(&[
            ("HOME", "/home/u"),
            ("SIDEKICK_SET_ENV", "WEBKIT_DISABLE_DMABUF_RENDERER,GST_PLUGIN_SYSTEM_PATH_1_0,GST_REGISTRY_1_0"),
            ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
            ("GST_PLUGIN_SYSTEM_PATH_1_0", "/home/u/.cache/dev.kickdesktop.app/gst-plugins"),
            ("GST_REGISTRY_1_0", "/home/u/.cache/dev.kickdesktop.app/gst-registry-0.8.27.bin"),
        ]);
        assert_eq!(host_env(env, Some(Path::new(APPDIR))), vars(&[("HOME", "/home/u")]));
    }

    #[test]
    fn keeps_entries_that_only_share_a_prefix_with_the_appdir_name() {
        // `/tmp/.mount_SideKiXother` is not inside `/tmp/.mount_SideKiX`.
        let env = vars(&[("PATH", "/tmp/.mount_SideKiX/usr/bin:/tmp/.mount_SideKiXother/bin:/usr/bin")]);
        assert_eq!(host_env(env, Some(Path::new(APPDIR))), vars(&[("PATH", "/tmp/.mount_SideKiXother/bin:/usr/bin")]));
    }
}

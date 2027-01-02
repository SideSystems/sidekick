#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! SideKick installer / uninstaller. One executable, two modes:
//! - no arguments: install (or update / reinstall / uninstall when already installed)
//! - `--uninstall`: remove SideKick (this is what the Apps & features entry runs)
//!
//! The SideKick app itself is embedded (deflate) and written to the install folder.

use std::{
    fs,
    io::Read,
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::Command,
    thread::sleep,
    time::Duration,
};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager};
use winreg::{enums::*, RegKey};

const PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.bin"));
const VERSION: &str = env!("APP_VERSION");
const PUBLISHER: &str = "Side Systems";
const UNINSTALLER: &str = "uninstall.exe";
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DETACHED_PROCESS: u32 = 0x0000_0008;
const STEP_PAUSE: Duration = Duration::from_millis(480);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Installed {
    version: String,
    dir: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Info {
    mode: &'static str,
    product: &'static str,
    version: &'static str,
    default_dir: String,
    installed: Option<Installed>,
    /// The app's own update setting (`auto`, `notify`, `off`), when it has stored one.
    update_mode: Option<String>,
}

#[derive(Serialize, Clone)]
struct Progress {
    pct: u32,
    label: String,
}

/// Everything that names an install. Stable and Nightly differ in every field, so they
/// install side by side without touching each other.
#[derive(Clone, Copy)]
struct Identity {
    product: &'static str,
    identifier: &'static str,
    main_exe: &'static str,
    uninstall_key: &'static str,
    aumid_key: &'static str,
    shortcut: &'static str,
    /// Where the previous NSIS installer remembered the install folder.
    legacy_key: Option<&'static str>,
    /// The exe name of older versions, closed and removed when updating.
    legacy_exe: Option<&'static str>,
}

fn identity(nightly: bool) -> Identity {
    if nightly {
        Identity {
            product: "SideKick Nightly",
            identifier: "systems.side.sidekick.nightly",
            main_exe: "sidekick-nightly.exe",
            uninstall_key: r"Software\Microsoft\Windows\CurrentVersion\Uninstall\SideKick Nightly",
            aumid_key: r"Software\Classes\AppUserModelId\systems.side.sidekick.nightly",
            shortcut: "SideKick Nightly.lnk",
            legacy_key: None,
            legacy_exe: None,
        }
    } else {
        Identity {
            product: "SideKick",
            identifier: "dev.kickdesktop.app",
            main_exe: "sidekick.exe",
            uninstall_key: r"Software\Microsoft\Windows\CurrentVersion\Uninstall\SideKick",
            aumid_key: r"Software\Classes\AppUserModelId\dev.kickdesktop.app",
            shortcut: "SideKick.lnk",
            legacy_key: Some(r"Software\kickdesktop\SideKick"),
            legacy_exe: Some("kick-desktop.exe"),
        }
    }
}

/// The channel this installer was built for (`SIDEKICK_CHANNEL=nightly` at build time).
fn id() -> Identity {
    identity(option_env!("SIDEKICK_CHANNEL") == Some("nightly"))
}

fn emit(app: &AppHandle, pct: u32, label: &str) {
    let _ = app.emit("progress", Progress { pct, label: label.into() });
    sleep(STEP_PAUSE);
}

fn env_dir(name: &str) -> PathBuf {
    PathBuf::from(std::env::var_os(name).unwrap_or_default())
}

fn installed() -> Option<Installed> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    if let Ok(key) = hkcu.open_subkey(id().uninstall_key) {
        if let Ok(dir) = key.get_value::<String, _>("InstallLocation") {
            let version = key.get_value::<String, _>("DisplayVersion").unwrap_or_default();
            return Some(Installed { version, dir: clean_path(&dir) });
        }
    }
    let dir: String = hkcu.open_subkey(id().legacy_key?).ok()?.get_value("").ok()?;
    Some(Installed { version: String::new(), dir: clean_path(&dir) })
}

/// The old NSIS installer stored some paths wrapped in quotes.
fn clean_path(raw: &str) -> String {
    raw.trim().trim_matches('"').to_string()
}

fn uninstall_mode() -> bool {
    std::env::args().any(|a| a == "--uninstall")
}

#[tauri::command]
fn get_info() -> Info {
    Info {
        mode: if uninstall_mode() { "uninstall" } else { "install" },
        product: id().product,
        version: VERSION,
        default_dir: env_dir("LOCALAPPDATA").join(id().product).display().to_string(),
        installed: installed(),
        update_mode: read_update_mode(),
    }
}

fn state_file() -> PathBuf {
    env_dir("APPDATA").join(id().identifier).join("app-state.json")
}

/// What the app last saved. For a file torn by a power cut that is the app's backup (src-tauri/src/state_backup.rs):
/// writing a new file over the torn one would hide the loss from the app, and it would not restore its settings.
/// An error means there is a file that cannot be opened, so nothing may be written over it.
fn read_state(path: &Path) -> std::io::Result<Option<Value>> {
    for file in [path, &path.with_file_name("app-state.backup.json")] {
        let Some(bytes) = read_if_there(file)? else { return Ok(None) };
        if let Ok(state) = serde_json::from_slice(&bytes) {
            return Ok(Some(state));
        }
    }
    Ok(None)
}

/// Another program, such as an antivirus, may hold the file for a moment.
fn read_if_there(path: &Path) -> std::io::Result<Option<Vec<u8>>> {
    let mut attempt = 1;
    loop {
        match fs::read(path) {
            Ok(bytes) => return Ok(Some(bytes)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
            Err(e) if attempt == 5 => return Err(e),
            Err(_) => attempt += 1,
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

fn read_update_mode() -> Option<String> {
    let state = read_state(&state_file()).ok()??;
    state.get("settings")?.get("updateMode")?.as_str().map(str::to_owned)
}

/// Writes the app's `settings.updateMode` into its store file. The app is not running at this point.
fn write_update_mode(mode: &str) -> Result<(), String> {
    let path = state_file();
    let mut state: Value = read_state(&path).map_err(|e| e.to_string())?.unwrap_or_else(|| json!({}));
    if !state.is_object() {
        state = json!({});
    }
    let settings = state.as_object_mut().expect("object").entry("settings").or_insert_with(|| json!({}));
    if !settings.is_object() {
        *settings = json!({});
    }
    settings["updateMode"] = json!(mode);
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::write(&path, serde_json::to_string_pretty(&state).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}

/// The installer's switch only chooses between automatic updates and being asked; an "off" the user
/// picked in the app stays off, and nothing is written when the answer matches what is already there.
fn apply_update_choice(auto: bool) -> Result<(), String> {
    let current = read_update_mode();
    let wanted = if auto {
        "auto"
    } else if current.as_deref().is_some_and(|c| c != "auto") {
        return Ok(());
    } else {
        "notify"
    };
    if current.as_deref().unwrap_or("auto") == wanted {
        return Ok(());
    }
    write_update_mode(wanted)
}

fn hidden(program: &str) -> Command {
    let mut cmd = Command::new(program);
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

/// The app's exe names, today's and older ones.
fn app_exes() -> impl Iterator<Item = &'static str> {
    [Some(id().main_exe), id().legacy_exe].into_iter().flatten()
}

fn kill_app() {
    for exe in app_exes() {
        let _ = hidden("taskkill").args(["/F", "/IM", exe]).status();
    }
    sleep(Duration::from_millis(350));
}

fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

fn run_powershell(script: &str) -> Result<(), String> {
    let status = hidden("powershell")
        .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script])
        .status()
        .map_err(|e| format!("Could not run PowerShell: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("Could not create the shortcuts.".into())
    }
}

fn inflate() -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    flate2::read::DeflateDecoder::new(PAYLOAD)
        .read_to_end(&mut out)
        .map_err(|e| format!("The installer is damaged: {e}"))?;
    Ok(out)
}

/// The app may still be shutting down or scanned by antivirus: retry briefly.
fn write_retry(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut last = String::new();
    for _ in 0..12 {
        match fs::write(path, bytes) {
            Ok(()) => return Ok(()),
            Err(e) => last = e.to_string(),
        }
        sleep(Duration::from_millis(300));
    }
    Err(format!("Could not write {}: {last}", path.display()))
}

fn do_install(progress: &dyn Fn(u32, &str), dir: &str, desktop: bool, auto_update: Option<bool>) -> Result<(), String> {
    let dir = PathBuf::from(dir.trim());
    if !dir.is_absolute() {
        return Err("Choose a full folder path, like C:\\Users\\you\\SideKick.".into());
    }

    let previous = installed().map(|i| PathBuf::from(i.dir));
    progress(6, "Preparing");
    kill_app();

    progress(18, "Creating folder");
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;

    progress(34, &format!("Copying {}", id().product));
    let exe_bytes = inflate()?;
    let exe_path = dir.join(id().main_exe);
    write_retry(&exe_path, &exe_bytes)?;
    if let Some(old) = id().legacy_exe {
        let _ = fs::remove_file(dir.join(old));
    }

    progress(60, "Adding the uninstaller");
    let me = std::env::current_exe().map_err(|e| e.to_string())?;
    let uninstaller = dir.join(UNINSTALLER);
    if me != uninstaller {
        let mut last = String::new();
        let mut copied = false;
        for _ in 0..12 {
            match fs::copy(&me, &uninstaller) {
                Ok(_) => {
                    copied = true;
                    break;
                }
                Err(e) => last = e.to_string(),
            }
            sleep(Duration::from_millis(300));
        }
        if !copied {
            return Err(format!("Could not write the uninstaller: {last}"));
        }
    }

    progress(76, "Creating shortcuts");
    let shortcut = ps_quote(id().shortcut);
    let desktop_cmd = if desktop {
        format!("& $mk (Join-Path ([Environment]::GetFolderPath('Desktop')) {shortcut})")
    } else {
        String::new()
    };
    // Taskbar pins point at the exe itself: move those of the old exe name to the new one.
    // Best effort: a pin that cannot be read or saved never fails the install.
    let pins_cmd = id().legacy_exe.map_or(String::new(), |old| {
        format!(
            ";$pins=Join-Path $env:APPDATA 'Microsoft\\Internet Explorer\\Quick Launch\\User Pinned\\TaskBar';\
             Get-ChildItem $pins -Filter *.lnk -ErrorAction SilentlyContinue|ForEach-Object{{try{{$s=$w.CreateShortcut($_.FullName);\
             if([IO.Path]::GetFileName($s.TargetPath) -eq {old}){{$s.TargetPath=$t;$s.WorkingDirectory=$wd;$s.IconLocation=$t;$s.Save()}}}}catch{{}}}}",
            old = ps_quote(old)
        )
    });
    run_powershell(&format!(
        "$ErrorActionPreference='Stop';$w=New-Object -ComObject WScript.Shell;$t={exe};$wd={dir};\
         $mk={{param($p) $s=$w.CreateShortcut($p);$s.TargetPath=$t;$s.WorkingDirectory=$wd;$s.IconLocation=$t;$s.Description={product};$s.Save()}};\
         & $mk (Join-Path ([Environment]::GetFolderPath('Programs')) {shortcut});{desktop_cmd}{pins_cmd}",
        product = ps_quote(id().product),
        exe = ps_quote(&exe_path.display().to_string()),
        dir = ps_quote(&dir.display().to_string()),
    ))?;

    progress(90, "Finishing up");
    // Moving to a different folder: drop the files of the old location
    if let Some(old) = previous.filter(|old| old != &dir) {
        for name in app_exes().chain([UNINSTALLER]) {
            let _ = fs::remove_file(old.join(name));
        }
        let _ = fs::remove_dir(&old);
    }
    register(&dir, &exe_path, &uninstaller, exe_bytes.len()).map_err(|e| format!("Could not register the app: {e}"))?;

    if let Some(auto) = auto_update {
        apply_update_choice(auto).map_err(|e| format!("Could not save the update setting: {e}"))?;
    }

    progress(100, "Done");
    Ok(())
}

fn register(dir: &Path, exe: &Path, uninstaller: &Path, size: usize) -> std::io::Result<()> {
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let (key, _) = hkcu.create_subkey(id().uninstall_key)?;
    key.set_value("DisplayName", &id().product)?;
    key.set_value("DisplayVersion", &VERSION)?;
    key.set_value("Publisher", &PUBLISHER)?;
    key.set_value("InstallLocation", &dir.display().to_string())?;
    key.set_value("DisplayIcon", &exe.display().to_string())?;
    key.set_value("UninstallString", &format!("\"{}\" --uninstall", uninstaller.display()))?;
    key.set_value("NoModify", &1u32)?;
    key.set_value("NoRepair", &1u32)?;
    key.set_value("EstimatedSize", &((size / 1024) as u32))?;
    if let Some(legacy) = id().legacy_key {
        let (legacy, _) = hkcu.create_subkey(legacy)?;
        legacy.set_value("", &dir.display().to_string())?;
    }
    // Gives toast notifications the right app name.
    let (aumid, _) = hkcu.create_subkey(id().aumid_key)?;
    aumid.set_value("DisplayName", &id().product)?;
    Ok(())
}

fn do_uninstall(app: &AppHandle, delete_data: bool) -> Result<(), String> {
    emit(app, 8, &format!("Closing {}", id().product));
    kill_app();

    let dir = installed()
        .map(|i| PathBuf::from(i.dir))
        .or_else(|| std::env::current_exe().ok().and_then(|p| p.parent().map(Path::to_path_buf)));

    emit(app, 28, "Removing shortcuts");
    run_powershell(&format!(
        "foreach($f in 'Programs','Desktop'){{$p=Join-Path ([Environment]::GetFolderPath($f)) {};if(Test-Path $p){{Remove-Item $p -Force}}}}",
        ps_quote(id().shortcut)
    ))?;

    emit(app, 50, "Removing files");
    if let Some(dir) = dir {
        // Only our own files are deleted, never the whole folder the user picked.
        for name in app_exes().chain([UNINSTALLER]) {
            let file = dir.join(name);
            for _ in 0..12 {
                if !file.exists() || fs::remove_file(&file).is_ok() {
                    break;
                }
                sleep(Duration::from_millis(300));
            }
        }
        let _ = fs::remove_dir(&dir); // only succeeds when empty
    }

    emit(app, 72, "Cleaning up the registry");
    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let _ = hkcu.delete_subkey_all(id().uninstall_key);
    if let Some(legacy) = id().legacy_key {
        let _ = hkcu.delete_subkey_all(legacy);
    }
    let _ = hkcu.delete_subkey_all(id().aumid_key);

    if delete_data {
        emit(app, 86, "Deleting your data");
        for base in ["APPDATA", "LOCALAPPDATA"] {
            let _ = fs::remove_dir_all(env_dir(base).join(id().identifier));
        }
    }

    emit(app, 100, "Done");
    Ok(())
}

#[tauri::command]
async fn install(app: AppHandle, dir: String, desktop: bool, auto_update: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || do_install(&|pct, label| emit(&app, pct, label), &dir, desktop, Some(auto_update)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn uninstall(app: AppHandle, delete_data: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || do_uninstall(&app, delete_data))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn launch(dir: String) -> Result<(), String> {
    let dir = PathBuf::from(dir);
    Command::new(dir.join(id().main_exe))
        .current_dir(&dir)
        // Do not hand the installer's WebView2 profile to the app.
        .env_remove("WEBVIEW2_USER_DATA_FOLDER")
        .creation_flags(DETACHED_PROCESS | CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Could not start {}: {e}", id().product))
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

/// `--silent`: what the in-app updater runs. No window: replace the files of the existing
/// install, then start SideKick again. Failures are written to %TEMP%sidekick-update.log.
fn run_silent() {
    let dir = installed().map(|i| i.dir).unwrap_or_else(|| env_dir("LOCALAPPDATA").join(id().product).display().to_string());
    let result = do_install(&|_, _| {}, &dir, false, None).and_then(|()| launch(dir));
    if let Err(error) = result {
        let _ = fs::write(std::env::temp_dir().join("sidekick-update.log"), error);
    }
}

fn main() {
    if std::env::args().any(|a| a == "--silent") {
        run_silent();
        return;
    }

    // The uninstaller lives inside the folder it deletes: run it from a temp copy.
    if uninstall_mode() && !std::env::args().any(|a| a == "--relaunched") {
        if let Ok(me) = std::env::current_exe() {
            let copy = std::env::temp_dir().join(format!("sidekick-uninstall-{}.exe", std::process::id()));
            if fs::copy(&me, &copy).is_ok()
                && Command::new(&copy)
                    .args(["--uninstall", "--relaunched"])
                    .creation_flags(DETACHED_PROCESS)
                    .spawn()
                    .is_ok()
            {
                return;
            }
        }
    }

    // Keep the installer's WebView2 profile out of the user's app data.
    std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", std::env::temp_dir().join("sidekick-setup-webview"));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                window.set_title(&format!("{} Setup", id().product))?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_info, install, uninstall, launch, quit])
        .run(tauri::generate_context!())
        .expect("failed to start the installer");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_identity_keeps_todays_install() {
        let id = identity(false);
        assert_eq!(id.product, "SideKick");
        assert_eq!(id.identifier, "dev.kickdesktop.app");
        assert_eq!(id.main_exe, "sidekick.exe");
        assert_eq!(id.legacy_exe, Some("kick-desktop.exe"));
        assert_eq!(id.uninstall_key, r"Software\Microsoft\Windows\CurrentVersion\Uninstall\SideKick");
        assert_eq!(id.aumid_key, r"Software\Classes\AppUserModelId\dev.kickdesktop.app");
        assert_eq!(id.shortcut, "SideKick.lnk");
        assert_eq!(id.legacy_key, Some(r"Software\kickdesktop\SideKick"));
    }

    #[test]
    fn nightly_identity_shares_nothing_with_stable() {
        let (s, n) = (identity(false), identity(true));
        assert_eq!(n.product, "SideKick Nightly");
        assert_eq!(n.identifier, "systems.side.sidekick.nightly");
        for (a, b) in [
            (s.product, n.product),
            (s.identifier, n.identifier),
            (s.main_exe, n.main_exe),
            (s.uninstall_key, n.uninstall_key),
            (s.aumid_key, n.aumid_key),
            (s.shortcut, n.shortcut),
        ] {
            assert_ne!(a, b);
        }
        assert_eq!(n.legacy_key, None);
        assert_eq!(n.legacy_exe, None);
    }

    #[test]
    fn a_torn_state_file_is_read_from_the_apps_backup() {
        let dir = std::env::temp_dir().join(format!("sidekick-setup-state-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let path = dir.join("app-state.json");
        fs::write(dir.join("app-state.backup.json"), r#"{"volume":1}"#).unwrap();
        let missing = read_state(&path).unwrap();
        fs::write(&path, "").unwrap();
        let torn = read_state(&path).unwrap();
        fs::write(&path, r#"{"volume":2}"#).unwrap();
        let whole = read_state(&path).unwrap();
        // A folder in its place cannot be opened as a file.
        fs::write(&path, "").unwrap();
        fs::remove_file(dir.join("app-state.backup.json")).unwrap();
        fs::create_dir(dir.join("app-state.backup.json")).unwrap();
        let unopened = read_state(&path);
        fs::remove_dir_all(&dir).unwrap();
        assert!(unopened.is_err(), "nothing may be written over it");
        assert_eq!(missing, None, "a fresh start");
        assert_eq!(torn, Some(json!({"volume":1})));
        assert_eq!(whole, Some(json!({"volume":2})));
    }
}

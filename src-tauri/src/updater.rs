//! In-app updates from GitHub Releases.
//!
//! - `latest.json` is published next to every release (see scripts/release.mjs).
//! - The installer it points to is signed with the maintainer's private key; the matching public
//!   key is compiled in here, so a compromised GitHub account or CDN cannot push code.
//! - On Windows, installing means running the downloaded `Setup.exe --silent --update` and
//!   exiting. The installer replaces the files and starts SideKick again.
//! - On Linux only an AppImage can replace itself: the signed AppImage from
//!   `platforms["linux-x86_64"]` is written over `$APPIMAGE` and the app restarts. Any other
//!   build cannot, so the frontend sends the user to the release page instead.
//! - *When* to install (not during a stream) is decided by the frontend.

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
use std::process::Command;
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use crate::error::{AppError, AppResult};
use crate::{kick, AppState};

const MANIFEST_URL: &str = "https://github.com/SideSystems/sidekick/releases/latest/download/latest.json";
const RELEASES_URL: &str = "https://api.github.com/repos/SideSystems/sidekick/releases?per_page=30";
const DOWNLOAD_PREFIX: &str = "https://github.com/SideSystems/sidekick/releases/download/";
const RELEASE_PAGE_PREFIX: &str = "https://github.com/SideSystems/sidekick/releases/tag/v";
/// SideKick Nightly (channel.rs) updates from the rolling `nightly` prerelease, which stable builds never see.
const NIGHTLY_MANIFEST_URL: &str = "https://github.com/SideSystems/sidekick/releases/download/nightly/latest.json";
const NIGHTLY_DOWNLOAD_PREFIX: &str = "https://github.com/SideSystems/sidekick/releases/download/nightly/";
const NIGHTLY_RELEASE_PAGE: &str = "https://github.com/SideSystems/sidekick/releases/tag/nightly";
/// The `latest.json` `platforms` key of the Linux AppImage.
const PLATFORM_KEY: &str = "linux-x86_64";
/// Base64 of the minisign public key file (same format as Tauri's `pubkey`).
const PUBLIC_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDVGNEY0ODhDNzlDOUZFMkYKUldRdi9zbDVqRWhQWDhzbkpsSEl0VlMzcFU4MFIrcGVaZHJqZWdsK0pYOGxDb2VCM1c3SzgyR2UK";
/// The Windows installer is a few MB, so anything far larger is not ours.
const MAX_INSTALLER_BYTES: usize = 64 * 1024 * 1024;
const INSTALLER_TIMEOUT: Duration = Duration::from_secs(300);
/// The AppImage carries WebKitGTK and GStreamer (about 150 MB), so it gets a far larger cap and
/// enough time on a slow line. `LINUX_UPDATE_MAX_BYTES` in scripts/linux.mjs mirrors this value,
/// so a release that could never install itself fails at build time.
const MAX_APPIMAGE_BYTES: usize = 512 * 1024 * 1024;
const APPIMAGE_TIMEOUT: Duration = Duration::from_secs(30 * 60);
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x0000_0008;

#[derive(Deserialize, Clone)]
struct Manifest {
    version: String,
    #[serde(default)]
    notes: String,
    /// The Windows installer. Empty in a manifest that carries no Windows build.
    #[serde(default)]
    url: String,
    /// Contents of the `.sig` file `tauri signer sign` writes for the installer.
    #[serde(default)]
    signature: String,
    /// The other OSes' builds, keyed like Tauri's own updater (`linux-x86_64`). Older manifests have none.
    #[serde(default)]
    platforms: HashMap<String, Asset>,
}

/// One downloadable build and its signature.
#[derive(Deserialize, Clone)]
struct Asset {
    url: String,
    signature: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    notes: String,
    /// Whether `update_install` can install this build itself; otherwise the user downloads it from `download_page`.
    installable: bool,
    download_page: String,
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    draft: bool,
}

/// One published version with its release notes, for Settings → Updates.
#[derive(Serialize)]
pub struct ReleaseNote {
    version: String,
    /// ISO date (`2026-10-09`), when GitHub knows it.
    date: Option<String>,
    notes: String,
}

/// The update found by the last check (its version and this OS's build), which `update_install` installs.
#[derive(Default)]
pub struct UpdateState {
    pending: Mutex<Option<(String, Asset)>>,
}

/// The build in `manifest` for `os` (`std::env::consts::OS`). Windows keeps the top-level pair that
/// every SideKick already in use reads; Linux takes its `platforms` entry.
fn asset_for(manifest: &Manifest, os: &str) -> Option<Asset> {
    match os {
        "windows" if !manifest.url.is_empty() => {
            Some(Asset { url: manifest.url.clone(), signature: manifest.signature.clone() })
        }
        "linux" => manifest.platforms.get(PLATFORM_KEY).cloned(),
        _ => None,
    }
}

/// Whether this build can install an update itself. On Linux only an AppImage can, because the
/// AppImage runtime tells it its own file in `$APPIMAGE`; a `cargo run` build cannot
/// replace itself. An AppImage in a folder the user cannot write (`/opt`, a read-only mount) cannot
/// either, and is told so up front instead of failing after every large download.
fn installable_on(os: &str, appimage: Option<&std::ffi::OsStr>, dir_writable: bool) -> bool {
    match os {
        "windows" => true,
        "linux" => appimage.is_some() && dir_writable,
        _ => false,
    }
}

/// The largest download `os` accepts as an update.
fn max_download_bytes(os: &str) -> usize {
    match os {
        "linux" => MAX_APPIMAGE_BYTES,
        _ => MAX_INSTALLER_BYTES,
    }
}

/// How long `os` waits for the whole update download.
fn download_timeout(os: &str) -> Duration {
    match os {
        "linux" => APPIMAGE_TIMEOUT,
        _ => INSTALLER_TIMEOUT,
    }
}

/// The temp file the new AppImage is written to before it is renamed over `appimage`.
#[cfg(target_os = "linux")]
fn appimage_temp_path(appimage: &std::path::Path) -> std::io::Result<std::path::PathBuf> {
    let name = appimage
        .file_name()
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "the AppImage path has no file name"))?;
    let mut temp_name = std::ffi::OsString::from(".");
    temp_name.push(name);
    temp_name.push(".new");
    Ok(appimage.with_file_name(temp_name))
}

/// Whether the update could be written next to `appimage`: creates and removes the same temp file
/// `install_appimage` uses, which is the only test that also catches read-only mounts and ACLs.
#[cfg(target_os = "linux")]
fn appimage_dir_writable(appimage: &std::path::Path) -> bool {
    let Ok(temp) = appimage_temp_path(appimage) else { return false };
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&temp) {
        Ok(_) => std::fs::remove_file(&temp).is_ok(),
        // A leftover from an interrupted install proves the folder was writable; it is overwritten later.
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => true,
        Err(_) => false,
    }
}

/// Whether the running build can replace itself (see `installable_on`).
fn installable_here() -> bool {
    let appimage = std::env::var_os("APPIMAGE");
    #[cfg(target_os = "linux")]
    let dir_writable = appimage.as_deref().is_some_and(|path| appimage_dir_writable(std::path::Path::new(path)));
    #[cfg(not(target_os = "linux"))]
    let dir_writable = false;
    installable_on(std::env::consts::OS, appimage.as_deref(), dir_writable)
}

fn parse_version(text: &str) -> Option<(u64, u64, u64)> {
    let mut parts = text.trim().trim_start_matches('v').split('.');
    let mut next = || -> Option<u64> {
        let part = parts.next()?;
        part.split(['-', '+']).next()?.parse().ok()
    };
    Some((next()?, next()?, next()?))
}

/// `X.Y.Z-nightly.YYYYMMDD.N` as (X.Y.Z, YYYYMMDD, N).
fn nightly_version(text: &str) -> Option<((u64, u64, u64), u64, u64)> {
    let (base, build) = text.trim().trim_start_matches('v').split_once("-nightly.")?;
    let (date, run) = build.split_once('.')?;
    Some((parse_version(base)?, date.parse().ok()?, run.parse().ok()?))
}

/// Whether `candidate` (the manifest's version) updates this build. Stable builds only take stable versions. A nightly
/// build (`build` = its `YYYYMMDD.N`, None in a local build) takes any later nightly, also of the same X.Y.Z.
fn is_newer_for(nightly: bool, candidate: &str, current: &str, build: Option<&str>) -> bool {
    if !nightly {
        return !candidate.contains('-') && is_newer(candidate, current);
    }
    let (Some(candidate), Some(current)) = (nightly_version(candidate), parse_version(current)) else {
        return false;
    };
    let own = build
        .and_then(|build| build.split_once('.'))
        .and_then(|(date, run)| Some((date.parse::<u64>().ok()?, run.parse::<u64>().ok()?)))
        .unwrap_or((0, 0));
    candidate > (current, own.0, own.1)
}

fn is_newer(candidate: &str, current: &str) -> bool {
    match (parse_version(candidate), parse_version(current)) {
        (Some(candidate), Some(current)) => candidate > current,
        _ => false,
    }
}

fn verify(data: &[u8], signature_b64: &str) -> Result<(), String> {
    let decode = |b64: &str| -> Result<String, String> {
        let bytes = STANDARD.decode(b64.trim()).map_err(|e| e.to_string())?;
        String::from_utf8(bytes).map_err(|e| e.to_string())
    };
    let key = PublicKey::decode(&decode(PUBLIC_KEY)?).map_err(|e| e.to_string())?;
    let signature = Signature::decode(&decode(signature_b64)?).map_err(|e| e.to_string())?;
    key.verify(data, &signature, false).map_err(|e| e.to_string())
}

/// The build for `os` in `manifest`, refused when it lives anywhere but under `prefix`.
fn checked_asset(manifest: &Manifest, os: &str, prefix: &str) -> AppResult<Option<Asset>> {
    match asset_for(manifest, os) {
        Some(asset) if !asset.url.starts_with(prefix) => {
            Err(AppError::InvalidResponse { message: "the update points to an unexpected address".into() })
        }
        asset => Ok(asset),
    }
}

/// The manifest at `url`. `Ok(None)`: nothing published there yet.
async fn fetch_manifest(state: &AppState, url: &str) -> AppResult<Option<Manifest>> {
    let response = state.http.get(url).send().await?;
    if response.status().as_u16() == 404 {
        return Ok(None);
    }
    if !response.status().is_success() {
        return Err(AppError::Http { status: response.status().as_u16(), detail: None });
    }
    let manifest = response
        .json()
        .await
        .map_err(|e| AppError::InvalidResponse { message: e.without_url().to_string() })?;
    Ok(Some(manifest))
}

/// What `update_check` found.
#[derive(Serialize)]
pub struct UpdateCheck {
    /// This build does not look for updates, so `info` says nothing about newer versions.
    disabled: bool,
    info: Option<UpdateInfo>,
}

/// Looks for a newer release.
#[tauri::command]
pub async fn update_check(state: State<'_, AppState>, updates: State<'_, UpdateState>) -> AppResult<UpdateCheck> {
    // `tauri dev`: an update would replace the installed app and close this one.
    if cfg!(debug_assertions) {
        return Ok(UpdateCheck { disabled: true, info: None });
    }
    Ok(UpdateCheck { disabled: false, info: find_update(&state, &updates).await? })
}

/// `Ok(None)`: up to date (or nothing published yet).
async fn find_update(state: &AppState, updates: &UpdateState) -> AppResult<Option<UpdateInfo>> {
    let nightly = crate::channel::nightly();
    let manifest_url = if nightly { NIGHTLY_MANIFEST_URL } else { MANIFEST_URL };
    let Some(manifest) = fetch_manifest(state, manifest_url).await? else {
        return Ok(None);
    };
    let prefix = if nightly { NIGHTLY_DOWNLOAD_PREFIX } else { DOWNLOAD_PREFIX };
    let Some(asset) = checked_asset(&manifest, std::env::consts::OS, prefix)? else {
        // This release has no build for this OS.
        *updates.pending.lock().expect("lock poisoned") = None;
        return Ok(None);
    };
    if !is_newer_for(nightly, &manifest.version, env!("CARGO_PKG_VERSION"), crate::channel::BUILD) {
        *updates.pending.lock().expect("lock poisoned") = None;
        return Ok(None);
    }
    let info = UpdateInfo {
        version: manifest.version.clone(),
        notes: manifest.notes,
        installable: installable_here(),
        download_page: if nightly {
            NIGHTLY_RELEASE_PAGE.to_string()
        } else {
            format!("{RELEASE_PAGE_PREFIX}{}", manifest.version)
        },
    };
    *updates.pending.lock().expect("lock poisoned") = Some((manifest.version, asset));
    Ok(Some(info))
}

/// The published versions, newest first, with the notes written on their GitHub releases.
#[tauri::command]
pub async fn update_history(state: State<'_, AppState>) -> AppResult<Vec<ReleaseNote>> {
    let response = state.http.get(RELEASES_URL).header("Accept", "application/vnd.github+json").send().await?;
    if response.status().as_u16() == 404 {
        return Ok(Vec::new());
    }
    if !response.status().is_success() {
        return Err(AppError::Http { status: response.status().as_u16(), detail: None });
    }
    let releases: Vec<Release> = response
        .json()
        .await
        .map_err(|e| AppError::InvalidResponse { message: e.without_url().to_string() })?;
    Ok(releases
        .into_iter()
        .filter(|r| !r.draft && parse_version(&r.tag_name).is_some())
        .map(|r| ReleaseNote {
            version: r.tag_name.trim_start_matches('v').to_owned(),
            date: r.published_at.map(|d| d.chars().take(10).collect()),
            notes: r.body.unwrap_or_default().chars().take(20_000).collect(),
        })
        .collect())
}

/// Starts the downloaded installer detached from SideKick so it outlives the exit that follows.
#[cfg(windows)]
fn launch_installer(path: &std::path::Path) -> AppResult<()> {
    Command::new(path)
        .args(["--silent", "--update"])
        .creation_flags(DETACHED_PROCESS | CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| AppError::Storage { message: format!("could not start the installer: {e}") })?;
    Ok(())
}

/// Writes the new AppImage next to the running one and renames it over it, so the file is never
/// half-written: the rename is atomic on one filesystem, and the running process keeps the old
/// inode open until it restarts.
#[cfg(target_os = "linux")]
fn install_appimage(bytes: &[u8], appimage: &std::path::Path) -> std::io::Result<()> {
    use std::os::unix::fs::PermissionsExt;

    let temp = appimage_temp_path(appimage)?;
    let result = std::fs::write(&temp, bytes)
        .and_then(|()| std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o755)))
        .and_then(|()| std::fs::rename(&temp, appimage));
    if result.is_err() {
        let _ = std::fs::remove_file(&temp);
    }
    result
}

/// Downloads `asset` and checks it carries the release key's signature. Shared by every OS, so the
/// size limit and the signature check cannot drift apart between them.
async fn download_verified(asset: &Asset) -> AppResult<Vec<u8>> {
    let client = reqwest::Client::builder()
        .user_agent(kick::USER_AGENT)
        .timeout(download_timeout(std::env::consts::OS))
        .connect_timeout(kick::CONNECT_TIMEOUT)
        .https_only(true)
        .build()?;
    let response = client.get(&asset.url).send().await?;
    if !response.status().is_success() {
        return Err(AppError::Http { status: response.status().as_u16(), detail: None });
    }
    let max_bytes = max_download_bytes(std::env::consts::OS);
    if response.content_length().is_some_and(|len| len > max_bytes as u64) {
        return Err(AppError::InvalidResponse { message: "the update is unexpectedly large".into() });
    }
    let bytes = response.bytes().await?;
    if bytes.len() > max_bytes {
        return Err(AppError::InvalidResponse { message: "the update is unexpectedly large".into() });
    }
    verify(&bytes, &asset.signature).map_err(|e| {
        log::warn!("update signature check failed: {e}");
        AppError::InvalidResponse { message: "the update's signature does not match, so it was not installed".into() }
    })?;
    Ok(bytes.into())
}

/// Downloads the update found by `update_check` and checks its signature. On Windows it then starts
/// the installer and exits; an AppImage writes itself over and restarts.
#[tauri::command]
pub async fn update_install(app: AppHandle, updates: State<'_, UpdateState>) -> AppResult<()> {
    let (version, asset) = updates
        .pending
        .lock()
        .expect("lock poisoned")
        .clone()
        .ok_or_else(|| AppError::invalid_request("there is no update to install"))?;

    #[cfg(windows)]
    {
        let bytes = download_verified(&asset).await?;
        // Only digits and dots end up in the file name.
        let file_version: String = version.chars().filter(|c| c.is_ascii_digit() || *c == '.').collect();
        let path = std::env::temp_dir().join(format!("SideKick_{file_version}_Setup.exe"));
        std::fs::write(&path, &bytes).map_err(|e| AppError::Storage { message: format!("could not save the update: {e}") })?;

        log::info!("update: starting the installer for {version}");
        launch_installer(&path)?;
        app.exit(0);
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        // Asked before downloading: only an AppImage can replace itself, and the download is large.
        let appimage = std::env::var_os("APPIMAGE")
            .map(std::path::PathBuf::from)
            .ok_or_else(|| AppError::invalid_request("this build installs updates from the download page"))?;
        let bytes = download_verified(&asset).await?;
        install_appimage(&bytes, &appimage)
            .map_err(|e| AppError::Storage { message: format!("could not save the update: {e}") })?;

        log::info!("update: installed the AppImage for {version}, restarting");
        // mpv must be gone before the process image is replaced, or its core thread crashes the exit.
        crate::native_player::shutdown();
        // Tauri resolves the current binary from `$APPIMAGE`, so this starts the new file.
        app.restart()
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    {
        let _ = (app, version, asset);
        Err(AppError::invalid_request("this build installs updates from the download page"))
    }
}

/// Settings → Updates: puts SideKick Nightly next to this app. On Windows it downloads the Nightly
/// installer, checks its signature and opens it, and this app keeps running. Elsewhere it returns
/// the page to download Nightly from.
#[tauri::command]
pub async fn nightly_install(state: State<'_, AppState>) -> AppResult<Option<String>> {
    #[cfg(not(windows))]
    {
        let _ = state;
        Ok(Some(NIGHTLY_RELEASE_PAGE.to_string()))
    }
    #[cfg(windows)]
    install_nightly_windows(&state).await
}

#[cfg(windows)]
async fn install_nightly_windows(state: &AppState) -> AppResult<Option<String>> {
    let missing = || AppError::invalid_request("SideKick Nightly is not published yet");
    let manifest = fetch_manifest(state, NIGHTLY_MANIFEST_URL).await?.ok_or_else(missing)?;
    let asset = checked_asset(&manifest, "windows", NIGHTLY_DOWNLOAD_PREFIX)?.ok_or_else(missing)?;
    let bytes = download_verified(&asset).await?;
    let path = std::env::temp_dir().join("SideKick_Nightly_Setup.exe");
    std::fs::write(&path, &bytes).map_err(|e| AppError::Storage { message: format!("could not save the installer: {e}") })?;
    log::info!("nightly: starting the installer for {}", manifest.version);
    Command::new(&path)
        .spawn()
        .map_err(|e| AppError::Storage { message: format!("could not start the installer: {e}") })?;
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    // `tauri signer sign` over this exact text, with the release key.
    const FIXTURE: &[u8] = b"sidekick update signature fixture";
    const FIXTURE_SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRdi9zbDVqRWhQWHpQNkNzalQ3R3diTUY0KzB5cGFVcFRmWU83MGNBSWNrWHEzRklReldlc3VHU2crOHBSRFI4ZnJuSmVGS2cxWkxNR0NacGg2aHpHK2xEUnBYaVBrK2djPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzkxNTM5NjYzCWZpbGU6Zml4dHVyZS50eHQKWGc1eXVXbHU0Y1RvbDdJNndyc29XaDlKbFdRWnRmTzlKYTZXRDZyVy81VVplU2xVRGpkazdHRHlCbDRNbmwvRjVtTnduajVISGdpRk5iSWVuUml5Q0E9PQo=";

    #[test]
    fn accepts_a_genuine_signature() {
        assert!(verify(FIXTURE, FIXTURE_SIGNATURE).is_ok());
    }

    #[test]
    fn rejects_tampered_data() {
        assert!(verify(b"sidekick update signature fixturf", FIXTURE_SIGNATURE).is_err());
    }

    #[test]
    fn rejects_garbage_signatures() {
        assert!(verify(FIXTURE, "not base64 at all").is_err());
        assert!(verify(FIXTURE, "").is_err());
    }

    #[test]
    fn compares_versions_numerically() {
        assert!(is_newer("0.2.10", "0.2.9"));
        assert!(is_newer("v1.0.0", "0.9.9"));
        assert!(!is_newer("0.2.3", "0.2.3"));
        assert!(!is_newer("0.2.2", "0.2.3"));
        assert!(!is_newer("garbage", "0.2.3"));
    }

    #[test]
    fn stable_never_takes_a_nightly() {
        assert!(!is_newer_for(false, "1.0.0-nightly.20270101.3", "0.9.0", None));
        assert!(is_newer_for(false, "1.0.0", "0.9.0", None));
    }

    #[test]
    fn nightly_takes_a_later_build_of_the_same_version() {
        assert!(is_newer_for(true, "1.0.0-nightly.20270102.1", "1.0.0", Some("20270101.7")));
        assert!(is_newer_for(true, "1.0.0-nightly.20270101.8", "1.0.0", Some("20270101.7")));
    }

    #[test]
    fn nightly_skips_the_same_or_an_older_build() {
        assert!(!is_newer_for(true, "1.0.0-nightly.20270101.7", "1.0.0", Some("20270101.7")));
        assert!(!is_newer_for(true, "0.9.0-nightly.20270105.1", "1.0.0", Some("20270101.7")));
        assert!(!is_newer_for(true, "garbage", "1.0.0", Some("20270101.7")));
    }

    #[test]
    fn nightly_without_a_build_id_takes_any_nightly_of_its_version() {
        assert!(is_newer_for(true, "1.0.0-nightly.20270101.1", "1.0.0", None));
    }

    #[test]
    fn the_rolling_nightly_tag_is_not_a_release_version() {
        assert!(parse_version("nightly").is_none());
    }

    fn manifest(top: &str, platforms: &str) -> Manifest {
        serde_json::from_str(&format!(r#"{{"version":"1.0.0",{top}"platforms":{platforms}}}"#)).unwrap()
    }

    const WIN: &str = r#""url":"W","signature":"WS","#;

    #[test]
    fn takes_an_asset_from_the_expected_address() {
        let m = manifest(r#""url":"https://ok/x.exe","signature":"S","#, "{}");
        assert_eq!(checked_asset(&m, "windows", "https://ok/").unwrap().unwrap().url, "https://ok/x.exe");
    }

    #[test]
    fn refuses_an_asset_from_another_address() {
        let m = manifest(r#""url":"https://evil/x.exe","signature":"S","#, "{}");
        assert!(checked_asset(&m, "windows", "https://ok/").is_err());
    }

    #[test]
    fn a_manifest_without_this_os_has_no_asset() {
        assert!(checked_asset(&manifest("", "{}"), "windows", "https://ok/").unwrap().is_none());
    }

    #[test]
    fn windows_keeps_the_top_level_asset() {
        let a = asset_for(&manifest(WIN, "{}"), "windows").unwrap();
        assert_eq!((a.url.as_str(), a.signature.as_str()), ("W", "WS"));
    }

    #[test]
    fn windows_ignores_a_linux_only_manifest() {
        assert!(asset_for(&manifest("", r#"{"linux-x86_64":{"url":"L","signature":"LS"}}"#), "windows").is_none());
    }

    #[test]
    fn linux_takes_its_platform_entry() {
        let a = asset_for(&manifest(WIN, r#"{"linux-x86_64":{"url":"L","signature":"LS"}}"#), "linux").unwrap();
        assert_eq!((a.url.as_str(), a.signature.as_str()), ("L", "LS"));
    }

    #[test]
    fn linux_ignores_a_manifest_without_its_platform() {
        assert!(asset_for(&manifest(WIN, "{}"), "linux").is_none());
    }

    #[test]
    fn old_manifests_still_parse() {
        let m: Manifest = serde_json::from_str(r#"{"version":"1.0.0","url":"W","signature":"WS"}"#).unwrap();
        assert!(m.platforms.is_empty());
    }

    #[test]
    fn only_an_appimage_installs_itself() {
        assert!(installable_on("windows", None, false));
        assert!(installable_on("linux", Some("/home/u/SideKick.AppImage".as_ref()), true));
        assert!(!installable_on("linux", None, true)); // cargo run
    }

    #[test]
    fn an_appimage_in_a_read_only_folder_is_not_installable() {
        assert!(!installable_on("linux", Some("/opt/SideKick.AppImage".as_ref()), false));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn an_appimage_is_replaced_executable() {
        let dir = std::env::temp_dir().join(format!("sidekick-update-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("SideKick.AppImage");
        std::fs::write(&target, b"old").unwrap();
        install_appimage(b"new", &target).unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"new");
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&target).unwrap().permissions().mode() & 0o777, 0o755);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_writable_folder_passes_the_check_and_leaves_nothing_behind() {
        let dir = std::env::temp_dir().join(format!("sidekick-writable-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("SideKick.AppImage");
        assert!(appimage_dir_writable(&target));
        assert!(!dir.join(".SideKick.AppImage.new").exists());
        assert!(!appimage_dir_writable(&dir.join("missing").join("SideKick.AppImage")));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn linux_allows_a_full_size_appimage() {
        assert_eq!(max_download_bytes("windows"), 64 * 1024 * 1024);
        assert_eq!(download_timeout("windows"), Duration::from_secs(300));
        assert_eq!(max_download_bytes("linux"), 512 * 1024 * 1024);
        assert_eq!(download_timeout("linux"), Duration::from_secs(30 * 60));
    }
}

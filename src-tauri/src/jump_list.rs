//! The taskbar button's right-click menu on Windows (the jump list): the favorite channels, the last ones watched and a task that
//! opens SideChat. Each channel is a link to SideKick itself with `--channel <key>`: a running SideKick gets it from the
//! single-instance plugin and opens the channel in a new panel; a fresh start opens it in the first one. Elsewhere this does nothing.
//!
//! A channel shows its avatar: the page draws it round and sends a PNG, saved here as an .ico (a PNG inside, which Windows reads) in
//! the app's data folder, named by its content; the ones no item uses any more are deleted.

// Elsewhere than Windows only the command shells stay, and the icon code goes unused.
#![cfg_attr(not(windows), allow(dead_code, unused_imports))]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use base64::Engine;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};

use crate::error::{AppError, AppResult};
use crate::AppState;

const ICON_DIR: &str = "jump-list-icons";
const MAX_AVATAR_BYTES: usize = 4 * 1024 * 1024;
const MAX_ICON_BYTES: usize = 256 * 1024;

pub const CHANNEL_ARG: &str = "--channel";
/// Windows shows at most this many items in a category of a jump list by default; more are cut anyway.
const MAX_PER_CATEGORY: usize = 10;

#[derive(Deserialize)]
pub struct JumpChannel {
    key: String,
    name: String,
    /// The avatar as a base64 PNG, when the page could draw it.
    icon: Option<String>,
}

/// The menu as the page builds it: the titles come translated.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JumpList {
    favorites_title: String,
    recent_title: String,
    sidechat_title: String,
    favorites: Vec<JumpChannel>,
    recent: Vec<JumpChannel>,
}

/// The channel a jump list item asks for (`--channel <key>`), checked, else None.
pub fn channel_from_args<S: AsRef<str>>(args: &[S]) -> Option<String> {
    let at = args.iter().position(|a| a.as_ref() == CHANNEL_ARG)?;
    let key = args.get(at + 1)?.as_ref();
    crate::twitch::is_channel_key(key).then(|| key.to_string())
}

/// Whether a link is a channel avatar on Kick's or Twitch's image hosts.
fn is_avatar_url(url: &reqwest::Url) -> bool {
    let host = url.host_str().unwrap_or("");
    url.scheme() == "https" && (host == "kick.com" || host.ends_with(".kick.com") || host == "static-cdn.jtvnw.net") && !url.path().contains("..")
}

/// The bytes of a channel avatar, for the page to draw into the jump list's icon: the hosts send no CORS headers for a canvas.
#[tauri::command]
pub async fn jump_list_avatar(state: State<'_, AppState>, url: String) -> AppResult<tauri::ipc::Response> {
    let url = reqwest::Url::parse(&url).map_err(|_| AppError::invalid_request("not an avatar"))?;
    if !is_avatar_url(&url) {
        return Err(AppError::invalid_request("not an avatar"));
    }
    let response = state.http.get(url).timeout(Duration::from_secs(8)).send().await?;
    let status = response.status();
    if !status.is_success() {
        return Err(AppError::Http { status: status.as_u16(), detail: None });
    }
    let bytes = response.bytes().await?;
    if bytes.len() > MAX_AVATAR_BYTES {
        return Err(AppError::InvalidResponse { message: "image is too large".into() });
    }
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

/// An .ico holding one PNG (Windows Vista and later read those). The PNG's own size goes in the header, 0 standing for 256.
fn ico_from_png(png: &[u8]) -> Option<Vec<u8>> {
    if !png.starts_with(b"\x89PNG\r\n\x1a\n") || png.len() < 24 {
        return None;
    }
    let side = |at: usize| u32::from_be_bytes(png[at..at + 4].try_into().unwrap());
    let byte = |px: u32| if px >= 256 { 0 } else { px as u8 };
    let mut ico = Vec::with_capacity(22 + png.len());
    ico.extend_from_slice(&[0, 0, 1, 0, 1, 0]);
    ico.extend_from_slice(&[byte(side(16)), byte(side(20)), 0, 0]);
    ico.extend_from_slice(&1u16.to_le_bytes());
    ico.extend_from_slice(&32u16.to_le_bytes());
    ico.extend_from_slice(&(png.len() as u32).to_le_bytes());
    ico.extend_from_slice(&22u32.to_le_bytes());
    ico.extend_from_slice(png);
    Some(ico)
}

/// Saves the avatars as icons and deletes the ones no channel uses now; returns each channel key's icon.
fn write_icons(dir: &Path, channels: &[&JumpChannel]) -> HashMap<String, PathBuf> {
    let _ = std::fs::create_dir_all(dir);
    let mut icons = HashMap::new();
    for channel in channels {
        let Some(png) = channel.icon.as_deref().and_then(|b| base64::engine::general_purpose::STANDARD.decode(b).ok()) else { continue };
        if png.len() > MAX_ICON_BYTES {
            continue;
        }
        let Some(ico) = ico_from_png(&png) else { continue };
        let hash = Sha256::digest(&ico);
        let name: String = hash[..8].iter().map(|b| format!("{b:02x}")).collect();
        let path = dir.join(format!("{name}.ico"));
        if path.exists() || std::fs::write(&path, &ico).is_ok() {
            icons.insert(channel.key.clone(), path);
        }
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !icons.values().any(|p| p == &path) {
                let _ = std::fs::remove_file(path);
            }
        }
    }
    icons
}

#[tauri::command]
pub async fn jump_list_set(app: AppHandle, list: JumpList) -> AppResult<()> {
    #[cfg(windows)]
    {
        let dir = app.path().app_local_data_dir().ok().map(|d| d.join(ICON_DIR));
        let result = tauri::async_runtime::spawn_blocking(move || {
            let channels: Vec<&JumpChannel> = list.favorites.iter().chain(&list.recent).collect();
            let icons = dir.map(|dir| write_icons(&dir, &channels)).unwrap_or_default();
            win::set(&list, &icons)
        })
        .await;
        match result {
            Ok(Err(e)) => log::warn!("jump list: could not set: {e}"),
            Err(e) => log::warn!("jump list: {e}"),
            Ok(Ok(())) => {}
        }
    }
    #[cfg(not(windows))]
    let _ = (app, list);
    Ok(())
}

#[cfg(windows)]
mod win {
    use windows::core::{Interface, HSTRING, PWSTR};
    use windows::Win32::Foundation::PROPERTYKEY;
    use windows::Win32::System::Com::StructuredStorage::PROPVARIANT;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED};
    use windows::Win32::System::Variant::VT_LPWSTR;
    use windows::Win32::UI::Shell::Common::{IObjectArray, IObjectCollection};
    use windows::Win32::UI::Shell::PropertiesSystem::IPropertyStore;
    use windows::Win32::UI::Shell::{DestinationList, EnumerableObjectCollection, ICustomDestinationList, IShellLinkW, SHStrDupW, ShellLink};

    use std::collections::HashMap;
    use std::path::PathBuf;

    use super::{JumpChannel, JumpList, CHANNEL_ARG, MAX_PER_CATEGORY};

    /// System.Title: the text a jump list shows for a link (from propkey.h, to spare a crate feature for one constant).
    const PKEY_TITLE: PROPERTYKEY = PROPERTYKEY { fmtid: windows::core::GUID::from_u128(0xf29f85e0_4ff9_1068_ab91_08002b27b3d9), pid: 2 };

    pub fn set(list: &JumpList, icons: &HashMap<String, PathBuf>) -> windows::core::Result<()> {
        unsafe {
            let initialized = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
            let result = build(list, icons);
            if initialized {
                CoUninitialize();
            }
            result
        }
    }

    unsafe fn build(list: &JumpList, icons: &HashMap<String, PathBuf>) -> windows::core::Result<()> {
        unsafe {
            let exe = std::env::current_exe().map_err(|e| windows::core::Error::new(windows::core::HRESULT(-1), e.to_string()))?;
            let exe = HSTRING::from(exe.as_os_str());
            let dest: ICustomDestinationList = CoCreateInstance(&DestinationList, None, CLSCTX_INPROC_SERVER)?;
            let mut slots = 0u32;
            // Items the user removed from the menu may not come back: Windows refuses the whole category then.
            let removed: IObjectArray = dest.BeginList(&mut slots)?;
            let removed = removed_arguments(&removed);

            let category = |title: &str, channels: &[JumpChannel]| -> windows::core::Result<()> {
                let items: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
                let mut any = false;
                for channel in channels.iter().take(MAX_PER_CATEGORY) {
                    // Checked again: the key goes into a command line.
                    if !crate::twitch::is_channel_key(&channel.key) {
                        continue;
                    }
                    let args = format!("{CHANNEL_ARG} {}", channel.key);
                    if removed.contains(&args) {
                        continue;
                    }
                    let icon = icons.get(&channel.key).map(|p| HSTRING::from(p.as_os_str()));
                    items.AddObject(&link(&exe, &args, &channel.name, icon.as_ref().unwrap_or(&exe))?)?;
                    any = true;
                }
                if any {
                    dest.AppendCategory(&HSTRING::from(title), &items.cast::<IObjectArray>()?)?;
                }
                Ok(())
            };
            category(&list.favorites_title, &list.favorites)?;
            category(&list.recent_title, &list.recent)?;

            let tasks: IObjectCollection = CoCreateInstance(&EnumerableObjectCollection, None, CLSCTX_INPROC_SERVER)?;
            tasks.AddObject(&link(&exe, "--sidechat", &list.sidechat_title, &exe)?)?;
            dest.AddUserTasks(&tasks.cast::<IObjectArray>()?)?;
            dest.CommitList()
        }
    }

    unsafe fn link(exe: &HSTRING, args: &str, title: &str, icon: &HSTRING) -> windows::core::Result<IShellLinkW> {
        unsafe {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            link.SetPath(exe)?;
            link.SetArguments(&HSTRING::from(args))?;
            link.SetIconLocation(icon, 0)?;
            let store: IPropertyStore = link.cast()?;
            // A VT_LPWSTR: the shell reads the title as one. PROPVARIANT's drop frees the string (CoTaskMemFree, as SHStrDupW allocates).
            let mut value = PROPVARIANT::default();
            let text: PWSTR = SHStrDupW(&HSTRING::from(title))?;
            (*value.Anonymous.Anonymous).vt = VT_LPWSTR;
            (*value.Anonymous.Anonymous).Anonymous.pwszVal = text;
            store.SetValue(&PKEY_TITLE, &value)?;
            store.Commit()?;
            Ok(link)
        }
    }

    unsafe fn removed_arguments(removed: &IObjectArray) -> Vec<String> {
        unsafe {
            let count = removed.GetCount().unwrap_or(0);
            (0..count)
                .filter_map(|i| removed.GetAt::<IShellLinkW>(i).ok())
                .filter_map(|link| {
                    let mut buffer = [0u16; 512];
                    link.GetArguments(&mut buffer).ok()?;
                    let end = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
                    Some(String::from_utf16_lossy(&buffer[..end]))
                })
                .collect()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{channel_from_args, ico_from_png, is_avatar_url};

    #[test]
    fn reads_the_channel_argument() {
        assert_eq!(channel_from_args(&["sidekick.exe", "--channel", "nightowl"]), Some("nightowl".into()));
        assert_eq!(channel_from_args(&["sidekick.exe", "--channel", "twitch:someone"]), Some("twitch:someone".into()));
        assert_eq!(channel_from_args(&["sidekick.exe", "--channel", "bad key\" --x"]), None);
        assert_eq!(channel_from_args(&["sidekick.exe", "--channel"]), None);
        assert_eq!(channel_from_args(&["sidekick.exe"]), None);
    }

    #[test]
    fn wraps_a_png_in_an_ico() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\x0dIHDR".to_vec();
        png.extend_from_slice(&64u32.to_be_bytes());
        png.extend_from_slice(&64u32.to_be_bytes());
        let ico = ico_from_png(&png).unwrap();
        assert_eq!(&ico[..8], &[0, 0, 1, 0, 1, 0, 64, 64]);
        assert_eq!(u32::from_le_bytes(ico[18..22].try_into().unwrap()), 22);
        assert_eq!(&ico[22..], &png[..]);
        assert!(ico_from_png(b"GIF89a").is_none());
    }

    #[test]
    fn fetches_only_avatars() {
        let ok = |u: &str| is_avatar_url(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://files.kick.com/images/user/1/profile_image/x.webp"));
        assert!(ok("https://static-cdn.jtvnw.net/jtv_user_pictures/a.png"));
        assert!(!ok("http://files.kick.com/a.png"));
        assert!(!ok("https://evil.com/a.png"));
        assert!(!ok("https://kick.com.evil.com/a.png"));
    }
}

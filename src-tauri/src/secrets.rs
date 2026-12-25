//! Secrets live in Windows Credential Manager on Windows, macOS Keychain on macOS,
//! and in the Secret Service (GNOME Keyring, KWallet) on Linux, via `keyring`,
//! never on disk in plain text and never in the WebView.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{LazyLock, Mutex, RwLock};

use keyring::Entry;
use serde::{Deserialize, Serialize};

use crate::error::AppResult;

fn service() -> &'static str {
    crate::channel::keyring_service(crate::channel::nightly())
}

const CLIENT_ID: &str = "kick.client_id";
const CLIENT_SECRET: &str = "kick.client_secret";
const REFRESH_TOKEN: &str = "kick.refresh_token";
/// kick.com website session (see web_session.rs). Full account access.
const WEB_SESSION: &str = "kick.web_session";
const TWITCH_REFRESH_TOKEN: &str = "twitch.refresh_token";
const SECRET_BUNDLE: &str = "sidekick.secrets.v1";

fn legacy_secret_keys() -> [&'static str; 5] {
    [
        CLIENT_ID,
        CLIENT_SECRET,
        REFRESH_TOKEN,
        WEB_SESSION,
        TWITCH_REFRESH_TOKEN,
    ]
}

/// In-memory cache over the OS keyring so hot API calls don't block Tokio worker threads
/// on Windows Credential Manager / Linux Secret Service IPC on every request.
static CACHE: LazyLock<RwLock<HashMap<&'static str, Option<String>>>> =
    LazyLock::new(|| RwLock::new(HashMap::new()));
static BUNDLE_CACHE: LazyLock<RwLock<Option<SecretBundle>>> = LazyLock::new(|| RwLock::new(None));
static BUNDLE_LOCK: LazyLock<Mutex<()>> = LazyLock::new(|| Mutex::new(()));
static ACCESS_DENIED: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Default, Deserialize, Serialize)]
struct SecretBundle {
    #[serde(default)]
    secrets: HashMap<String, String>,
}

fn bundle_from_legacy(values: impl IntoIterator<Item = (String, String)>) -> SecretBundle {
    SecretBundle {
        secrets: values.into_iter().collect(),
    }
}

fn is_access_denied(error: &keyring::Error) -> bool {
    matches!(
        error,
        keyring::Error::PlatformFailure(_) | keyring::Error::NoStorageAccess(_)
    )
}

fn keyring_error(error: keyring::Error) -> crate::error::AppError {
    if is_access_denied(&error) {
        ACCESS_DENIED.store(true, Ordering::Release);
    }
    error.into()
}

fn keyring_entry(key: &str) -> AppResult<Entry> {
    Entry::new(service(), key).map_err(keyring_error)
}

pub struct AppCredentials {
    pub client_id: String,
    /// `None`: token requests go through the proxy, which holds the secret (release builds).
    pub client_secret: Option<String>,
}

fn read_keyring(key: &str) -> AppResult<Option<String>> {
    match keyring_entry(key)?.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(error) => Err(keyring_error(error)),
    }
}

fn delete_legacy_secrets() -> AppResult<()> {
    for key in legacy_secret_keys() {
        match keyring_entry(key)?.delete_credential() {
            Ok(()) => {}
            Err(keyring::Error::NoEntry) => {}
            Err(error) => return Err(keyring_error(error)),
        }
    }
    Ok(())
}

fn read_bundle() -> AppResult<SecretBundle> {
    let _lock = BUNDLE_LOCK
        .lock()
        .map_err(|_| crate::error::AppError::Storage {
            message: "could not lock the SideKick secret store".into(),
        })?;
    read_bundle_locked()
}

fn read_bundle_locked() -> AppResult<SecretBundle> {
    if ACCESS_DENIED.load(Ordering::Acquire) {
        return Err(crate::error::AppError::Storage {
            message: "access to the SideKick secret store was denied".into(),
        });
    }
    if let Ok(cache) = BUNDLE_CACHE.read() {
        if let Some(bundle) = cache.as_ref() {
            return Ok(bundle.clone());
        }
    }

    let bundle = match read_keyring(SECRET_BUNDLE)? {
        Some(json) => {
            let bundle =
                serde_json::from_str(&json).map_err(|error| crate::error::AppError::Storage {
                    message: format!("could not read the SideKick secret bundle: {error}"),
                })?;
            delete_legacy_secrets()?;
            bundle
        }
        None => {
            let mut legacy = Vec::new();
            for key in legacy_secret_keys() {
                if let Some(value) = read_keyring(key)? {
                    legacy.push((key.to_owned(), value));
                }
            }
            let bundle = bundle_from_legacy(legacy);
            if !bundle.secrets.is_empty() {
                let json = serde_json::to_string(&bundle).map_err(|error| {
                    crate::error::AppError::Storage {
                        message: format!("could not write the SideKick secret bundle: {error}"),
                    }
                })?;
                keyring_entry(SECRET_BUNDLE)?
                    .set_password(&json)
                    .map_err(keyring_error)?;
                delete_legacy_secrets()?;
            }
            bundle
        }
    };

    if let Ok(mut cache) = BUNDLE_CACHE.write() {
        *cache = Some(bundle.clone());
    }
    Ok(bundle)
}

fn read(key: &'static str) -> AppResult<Option<String>> {
    if let Ok(cache) = CACHE.read() {
        if let Some(cached) = cache.get(key) {
            return Ok(cached.clone());
        }
    }
    let value = read_bundle()?.secrets.get(key).cloned();
    if let Ok(mut cache) = CACHE.write() {
        cache.insert(key, value.clone());
    }
    Ok(value)
}

fn write(key: &'static str, value: &str) -> AppResult<()> {
    let _lock = BUNDLE_LOCK
        .lock()
        .map_err(|_| crate::error::AppError::Storage {
            message: "could not lock the SideKick secret store".into(),
        })?;
    ACCESS_DENIED.store(false, Ordering::Release);
    let mut bundle = read_bundle_locked()?;
    bundle.secrets.insert(key.to_owned(), value.to_owned());
    let json = serde_json::to_string(&bundle).map_err(|error| crate::error::AppError::Storage {
        message: format!("could not write the SideKick secret bundle: {error}"),
    })?;
    keyring_entry(SECRET_BUNDLE)?
        .set_password(&json)
        .map_err(keyring_error)?;
    if let Ok(mut cache) = BUNDLE_CACHE.write() {
        *cache = Some(bundle);
    }
    if let Ok(mut cache) = CACHE.write() {
        cache.insert(key, Some(value.to_owned()));
    }
    Ok(())
}

fn delete(key: &'static str) -> AppResult<()> {
    let _lock = BUNDLE_LOCK
        .lock()
        .map_err(|_| crate::error::AppError::Storage {
            message: "could not lock the SideKick secret store".into(),
        })?;
    ACCESS_DENIED.store(false, Ordering::Release);
    let mut bundle = read_bundle_locked()?;
    bundle.secrets.remove(key);
    let json = serde_json::to_string(&bundle).map_err(|error| crate::error::AppError::Storage {
        message: format!("could not write the SideKick secret bundle: {error}"),
    })?;
    keyring_entry(SECRET_BUNDLE)?
        .set_password(&json)
        .map_err(keyring_error)?;
    if let Ok(mut cache) = BUNDLE_CACHE.write() {
        *cache = Some(bundle);
    }
    if let Ok(mut cache) = CACHE.write() {
        cache.insert(key, None);
    }
    Ok(())
}

/// The Kick developer app baked into this build (see build.rs), if any. The client ID is public.
/// The secret is only baked in for local builds without a proxy; releases leave it out.
pub fn builtin_credentials() -> Option<AppCredentials> {
    let client_id = option_env!("KICK_CLIENT_ID").filter(|v| !v.is_empty())?;
    let client_secret = option_env!("KICK_CLIENT_SECRET")
        .filter(|v| !v.is_empty())
        .map(str::to_owned);
    Some(AppCredentials {
        client_id: client_id.to_owned(),
        client_secret,
    })
}

/// A developer app the user entered themselves; it takes precedence over the built-in one.
pub fn custom_credentials() -> AppResult<Option<AppCredentials>> {
    let (Some(client_id), Some(client_secret)) = (read(CLIENT_ID)?, read(CLIENT_SECRET)?) else {
        return Ok(None);
    };
    Ok(Some(AppCredentials {
        client_id,
        client_secret: Some(client_secret),
    }))
}

pub fn app_credentials() -> AppResult<Option<AppCredentials>> {
    Ok(custom_credentials()?.or_else(builtin_credentials))
}

pub fn save_app_credentials(credentials: &AppCredentials) -> AppResult<()> {
    write(CLIENT_ID, &credentials.client_id)?;
    write(
        CLIENT_SECRET,
        credentials.client_secret.as_deref().unwrap_or_default(),
    )
}

pub fn clear_app_credentials() -> AppResult<()> {
    delete(CLIENT_ID)?;
    delete(CLIENT_SECRET)
}

pub fn refresh_token() -> AppResult<Option<String>> {
    read(REFRESH_TOKEN)
}

pub fn save_refresh_token(token: &str) -> AppResult<()> {
    write(REFRESH_TOKEN, token)
}

pub fn clear_refresh_token() -> AppResult<()> {
    delete(REFRESH_TOKEN)
}

pub fn web_session() -> AppResult<Option<String>> {
    read(WEB_SESSION)
}

pub fn save_web_session(token: &str) -> AppResult<()> {
    write(WEB_SESSION, token)
}

pub fn clear_web_session() -> AppResult<()> {
    delete(WEB_SESSION)
}

pub fn twitch_refresh_token() -> AppResult<Option<String>> {
    read(TWITCH_REFRESH_TOKEN)
}

pub fn save_twitch_refresh_token(token: &str) -> AppResult<()> {
    write(TWITCH_REFRESH_TOKEN, token)
}

pub fn clear_twitch_refresh_token() -> AppResult<()> {
    delete(TWITCH_REFRESH_TOKEN)
}

#[cfg(test)]
mod unit_tests {
    use super::*;

    #[test]
    fn legacy_secrets_migrate_to_bundle() {
        let bundle = bundle_from_legacy([
            (WEB_SESSION.to_owned(), "session".to_owned()),
            (REFRESH_TOKEN.to_owned(), "refresh".to_owned()),
        ]);

        assert_eq!(
            bundle.secrets.get(WEB_SESSION).map(String::as_str),
            Some("session")
        );
        assert_eq!(
            bundle.secrets.get(REFRESH_TOKEN).map(String::as_str),
            Some("refresh")
        );
        assert_eq!(legacy_secret_keys().len(), 5);
    }

    #[test]
    fn logout_removes_migrated_web_session() {
        let mut bundle = bundle_from_legacy([(WEB_SESSION.to_owned(), "session".to_owned())]);
        bundle.secrets.remove(WEB_SESSION);

        assert_eq!(bundle.secrets.get(WEB_SESSION), None);
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    /// Needs a running Secret Service, so it is opt-in: `cargo test -- --ignored`.
    #[test]
    #[ignore]
    fn a_secret_outlives_its_entry() {
        let key = "test.roundtrip";
        write(key, "value").unwrap();
        // A fresh `Entry`: the mock store, which `keyring` falls back to without a backend, fails here.
        assert_eq!(read_keyring(key).unwrap().as_deref(), Some("value"));
        delete(key).unwrap();
        assert_eq!(read_keyring(key).unwrap(), None);
    }
}

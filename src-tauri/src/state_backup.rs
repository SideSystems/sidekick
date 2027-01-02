//! Keeps `app-state.json` (settings, favourites, drafts) through a power cut.
//!
//! The store plugin overwrites that file in place, so a cut in the middle leaves it empty or torn, and the plugin then starts
//! with nothing. Here the same state first goes to a copy beside it, which replaces the last copy only once it is safely on
//! the disk. A file that cannot be read is replaced by that copy.

use std::collections::HashMap;
use std::error::Error;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde_json::Value;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Runtime};

type State = HashMap<String, Value>;
type Failure = Box<dyn Error + Send + Sync>;

const BACKUP_FILE: &str = "app-state.backup.json";

/// The plugin takes plain functions, so the folder waits here. The app has a single store (src/lib/persist.ts).
static DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_store::Builder::default()
        .default_serialize_fn(|state| to_bytes(DIR.get().map(PathBuf::as_path), state))
        .default_deserialize_fn(|bytes| from_bytes(DIR.get().map(PathBuf::as_path), bytes))
        .build()
}

/// Call before the first window opens: it loads the state.
pub fn init<R: Runtime>(app: &AppHandle<R>) {
    match app.path().app_data_dir() {
        Ok(dir) => drop(DIR.set(dir)),
        Err(e) => log::warn!("app state: no backup, the folder is unknown: {e}"),
    }
}

/// Called right before the plugin overwrites `app-state.json` with the returned bytes.
fn to_bytes(dir: Option<&Path>, state: &State) -> Result<Vec<u8>, Failure> {
    let bytes = serde_json::to_vec_pretty(state)?;
    if let Some(Err(e)) = dir.map(|dir| write_backup(dir, &bytes)) {
        log::warn!("app state: the backup could not be written: {e}");
    }
    Ok(bytes)
}

fn from_bytes(dir: Option<&Path>, bytes: &[u8]) -> Result<State, Failure> {
    serde_json::from_slice(bytes).or_else(|unreadable| {
        log::warn!("app state: app-state.json cannot be read ({} bytes): {unreadable}", bytes.len());
        let backup = dir.ok_or(unreadable)?.join(BACKUP_FILE);
        let state = serde_json::from_slice(&fs::read(backup)?)?;
        log::info!("app state: restored from the backup");
        Ok(state)
    })
}

/// On the disk before it gets its name, so there is always one whole backup.
fn write_backup(dir: &Path, bytes: &[u8]) -> io::Result<()> {
    let temporary = temporary(dir);
    let mut file = File::create(&temporary)?;
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    fs::rename(temporary, dir.join(BACKUP_FILE))?;
    // On Linux the new name is only safe once the folder is on the disk too.
    #[cfg(unix)]
    File::open(dir)?.sync_all()?;
    Ok(())
}

fn temporary(dir: &Path) -> PathBuf {
    dir.join(format!("{BACKUP_FILE}.tmp"))
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicU32, Ordering};

    use super::*;

    /// An empty folder, gone with the test.
    struct Folder(PathBuf);

    impl Folder {
        fn new() -> Self {
            static COUNT: AtomicU32 = AtomicU32::new(0);
            let name = format!("sidekick-state-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed));
            let dir = std::env::temp_dir().join(name);
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn state(volume: u32) -> State {
        HashMap::from([("onboarding-seen".into(), Value::Bool(true)), ("volume".into(), volume.into())])
    }

    #[test]
    fn a_torn_file_is_replaced_by_the_last_saved_state() {
        let dir = Folder::new();
        to_bytes(Some(&dir.0), &state(1)).unwrap();
        let whole = to_bytes(Some(&dir.0), &state(2)).unwrap();
        for torn in [&b""[..], &[0; 64], &whole[..whole.len() / 2]] {
            assert_eq!(from_bytes(Some(&dir.0), torn).unwrap(), state(2));
        }
    }

    #[test]
    fn a_readable_file_wins_over_the_backup() {
        let dir = Folder::new();
        let older = to_bytes(Some(&dir.0), &state(1)).unwrap();
        to_bytes(Some(&dir.0), &state(2)).unwrap();
        assert_eq!(from_bytes(Some(&dir.0), &older).unwrap(), state(1));
    }

    #[test]
    fn a_torn_file_without_a_backup_is_an_error() {
        let dir = Folder::new();
        assert!(from_bytes(Some(&dir.0), b"").is_err());
        assert!(from_bytes(None, b"").is_err());
    }

    #[test]
    fn a_backup_that_cannot_be_written_does_not_stop_saving() {
        let dir = Folder::new();
        let bytes = to_bytes(Some(&dir.0.join("missing")), &state(1)).unwrap();
        assert_eq!(from_bytes(None, &bytes).unwrap(), state(1));
    }

    #[test]
    fn a_cut_while_the_backup_is_written_leaves_the_last_one() {
        let dir = Folder::new();
        to_bytes(Some(&dir.0), &state(1)).unwrap();
        fs::write(temporary(&dir.0), b"{\"onboarding").unwrap();
        assert_eq!(from_bytes(Some(&dir.0), b"").unwrap(), state(1));
    }
}

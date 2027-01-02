//! Keeps `app-state.json` (settings, favourites, drafts) through a power cut.
//!
//! The store plugin overwrites that file in place, so a cut in the middle leaves it empty or torn, and the plugin then starts
//! with nothing. Here the same state first goes to a copy beside it, which replaces the last copy only once it is safely on
//! the disk. A file with unreadable content is replaced by that copy. When a file cannot be opened at all, this run saves
//! nothing, so the next start still finds everything.

use std::collections::HashMap;
use std::error::Error;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Duration;

use serde_json::Value;
use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, Runtime};

type State = HashMap<String, Value>;
type Failure = Box<dyn Error + Send + Sync>;

const STATE_FILE: &str = "app-state.json";
const BACKUP_FILE: &str = "app-state.backup.json";
const READ_ATTEMPTS: u32 = 5;
const READ_RETRY: Duration = Duration::from_millis(100);

/// The plugin takes plain functions, so the folder waits here. The app has a single store (src/lib/persist.ts).
static BACKUP: OnceLock<Backup> = OnceLock::new();

struct Backup {
    dir: PathBuf,
    /// The saved state is there but could not be read, so nothing may be written over it.
    unread: AtomicBool,
}

impl Backup {
    fn new(dir: PathBuf) -> Self {
        Self { dir, unread: AtomicBool::new(false) }
    }

    /// Another program, such as an antivirus, may hold the file for a moment.
    fn read(&self, name: &str) -> io::Result<Vec<u8>> {
        let path = self.dir.join(name);
        let mut attempt = 1;
        loop {
            match fs::read(&path) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => {
                    if attempt == READ_ATTEMPTS {
                        log::warn!("app state: {name} cannot be opened, nothing is saved until the next start: {e}");
                        self.unread.store(true, Ordering::Relaxed);
                        return Err(e);
                    }
                }
                done => return done,
            }
            attempt += 1;
            std::thread::sleep(READ_RETRY);
        }
    }
}

pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    tauri_plugin_store::Builder::default()
        .default_serialize_fn(|state| to_bytes(BACKUP.get(), state))
        .default_deserialize_fn(|bytes| from_bytes(BACKUP.get(), bytes))
        .build()
}

/// Call before the first window opens: it loads the state.
pub fn init<R: Runtime>(app: &AppHandle<R>) {
    match app.path().app_data_dir() {
        Ok(dir) => {
            let backup = BACKUP.get_or_init(|| Backup::new(dir));
            // The plugin would start empty without a word when it cannot open the file.
            let _ = backup.read(STATE_FILE);
        }
        Err(e) => log::warn!("app state: no backup, the folder is unknown: {e}"),
    }
}

/// Called right before the plugin overwrites `app-state.json` with the returned bytes.
fn to_bytes(backup: Option<&Backup>, state: &State) -> Result<Vec<u8>, Failure> {
    let bytes = serde_json::to_vec_pretty(state)?;
    if backup.is_some_and(|backup| backup.unread.load(Ordering::Relaxed)) {
        // An error stops the plugin from writing app-state.json.
        return Err("the saved state could not be read, so it is not written over".into());
    }
    if let Some(Err(e)) = backup.map(|backup| write_backup(backup, &bytes)) {
        log::warn!("app state: the backup could not be written: {e}");
    }
    Ok(bytes)
}

fn from_bytes(backup: Option<&Backup>, bytes: &[u8]) -> Result<State, Failure> {
    if let Some(backup) = backup {
        // The plugin could open app-state.json after all.
        backup.unread.store(false, Ordering::Relaxed);
    }
    serde_json::from_slice(bytes).or_else(|unreadable| {
        log::warn!("app state: app-state.json cannot be read ({} bytes): {unreadable}", bytes.len());
        let state = serde_json::from_slice(&backup.ok_or(unreadable)?.read(BACKUP_FILE)?)?;
        log::info!("app state: restored from the backup");
        Ok(state)
    })
}

/// On the disk before it gets its name, so there is always one whole backup.
fn write_backup(backup: &Backup, bytes: &[u8]) -> io::Result<()> {
    let dir = &backup.dir;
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
    use std::sync::atomic::AtomicU32;

    use super::*;

    /// An empty folder, gone with the test.
    struct Folder(Backup);

    impl Folder {
        fn new() -> Self {
            static COUNT: AtomicU32 = AtomicU32::new(0);
            let name = format!("sidekick-state-{}-{}", std::process::id(), COUNT.fetch_add(1, Ordering::Relaxed));
            let dir = std::env::temp_dir().join(name);
            fs::create_dir_all(&dir).unwrap();
            Self(Backup::new(dir))
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0.dir);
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
        let bytes = to_bytes(Some(&Backup::new(dir.0.dir.join("missing"))), &state(1)).unwrap();
        assert_eq!(from_bytes(None, &bytes).unwrap(), state(1));
    }

    #[test]
    fn a_cut_while_the_backup_is_written_leaves_the_last_one() {
        let dir = Folder::new();
        to_bytes(Some(&dir.0), &state(1)).unwrap();
        fs::write(temporary(&dir.0.dir), b"{\"onboarding").unwrap();
        assert_eq!(from_bytes(Some(&dir.0), b"").unwrap(), state(1));
    }

    /// A folder in its place cannot be read on any system.
    #[test]
    fn nothing_is_saved_over_a_backup_that_cannot_be_opened() {
        let dir = Folder::new();
        fs::create_dir(dir.0.dir.join(BACKUP_FILE)).unwrap();
        assert!(from_bytes(Some(&dir.0), b"").is_err());
        assert!(to_bytes(Some(&dir.0), &state(1)).is_err());
    }

    #[test]
    fn nothing_is_saved_when_the_state_file_cannot_be_opened() {
        let dir = Folder::new();
        let whole = to_bytes(Some(&dir.0), &state(1)).unwrap();
        fs::create_dir(dir.0.dir.join(STATE_FILE)).unwrap();
        assert!(dir.0.read(STATE_FILE).is_err());
        assert!(to_bytes(Some(&dir.0), &State::new()).is_err());
        assert_eq!(fs::read(dir.0.dir.join(BACKUP_FILE)).unwrap(), whole);
        from_bytes(Some(&dir.0), &whole).unwrap();
        assert!(to_bytes(Some(&dir.0), &state(2)).is_ok(), "the plugin could open it after all");
    }

    #[test]
    fn a_first_start_saves() {
        let dir = Folder::new();
        assert!(dir.0.read(STATE_FILE).is_err());
        assert!(to_bytes(Some(&dir.0), &state(1)).is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn a_backup_locked_for_a_moment_is_still_read() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = Folder::new();
        to_bytes(Some(&dir.0), &state(1)).unwrap();
        let lock = fs::OpenOptions::new().read(true).share_mode(0).open(dir.0.dir.join(BACKUP_FILE)).unwrap();
        let release = std::thread::spawn(move || {
            std::thread::sleep(READ_RETRY / 2);
            drop(lock);
        });
        assert_eq!(from_bytes(Some(&dir.0), b"").unwrap(), state(1));
        release.join().unwrap();
    }

}

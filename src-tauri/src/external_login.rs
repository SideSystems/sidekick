//! Kick.com sign-in through an installed browser (Linux only).
//!
//! Kick's bot protection answers 429 to the kick.com login form in any
//! WebKitGTK window, so on Linux the login runs in a real browser instead: a
//! Chromium-family browser in app mode if one is installed, Firefox otherwise.
//! It always runs on a throwaway profile the app creates and deletes again, so
//! the user's own browser profiles are never read or touched, and the only
//! thing taken from it is the `session_token` cookie.
//!
//! The browser runs until a working session is stored and then shows Kick's
//! OAuth approval, so the whole sign-in still happens in one window, like the
//! in-app flow on Windows. Closing it cancels.

use std::ffi::OsStr;
use std::future::Future;
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use aes::cipher::{block_padding::Pkcs7, BlockDecryptMut, KeyIvInit};
use rusqlite::{Connection, OpenFlags, OptionalExtension};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};
use crate::web_session::{focus_main, store_session, LOGIN_URL, POLL_INTERVAL, SIGN_IN_TIMEOUT};
use crate::AppState;

/// Which command-line dialect and cookie store a browser has.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Family {
    Chromium,
    Firefox,
}

/// An installed browser the sign-in can run in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Browser {
    pub family: Family,
    pub program: PathBuf,
    /// The snap name when the browser is a snap. Snap confinement denies it hidden
    /// directories like `~/.local`, so its profile has to live elsewhere.
    pub snap: Option<String>,
}

/// Browsers in the order they are tried. Chromium-family browsers come first:
/// app mode gives a plain window with only the login page, without tabs or an
/// address bar, which Firefox can no longer do.
const CANDIDATES: [(&str, Family); 11] = [
    ("chromium", Family::Chromium),
    ("chromium-browser", Family::Chromium),
    ("google-chrome-stable", Family::Chromium),
    ("google-chrome", Family::Chromium),
    ("brave-browser", Family::Chromium),
    ("brave", Family::Chromium),
    ("microsoft-edge-stable", Family::Chromium),
    ("vivaldi-stable", Family::Chromium),
    ("firefox", Family::Firefox),
    ("firefox-esr", Family::Firefox),
    ("librewolf", Family::Firefox),
];

/// Where snapd puts the launchers of installed snaps.
const SNAP_BIN: &str = "/snap/bin";

/// The first installed browser among the candidates. `lookup` finds a program
/// by name (`path_lookup` in the app), `in_snap_bin` says whether a launcher of
/// that name is in `/snap/bin` (`in_snap_bin` in the app); the tests pass fixed
/// answers for both.
///
/// Ubuntu's `/usr/bin/firefox` and `/usr/bin/chromium-browser` are shell
/// scripts that start the snap, and `/usr/bin` comes before `/snap/bin` on the
/// `PATH`, so the program found there doesn't look like a snap. A candidate with
/// a snap launcher is therefore started as that snap, so its profile goes where
/// the snap can open it.
pub fn find_browser(lookup: impl Fn(&str) -> Option<PathBuf>, in_snap_bin: impl Fn(&str) -> bool) -> Option<Browser> {
    CANDIDATES.iter().find_map(|&(name, family)| {
        let program = lookup(name)?;
        if in_snap_bin(name) {
            return Some(Browser { family, program: Path::new(SNAP_BIN).join(name), snap: Some(name.into()) });
        }
        let resolved = std::fs::canonicalize(&program).unwrap_or_else(|_| program.clone());
        let snap = snap_name(&program, &resolved);
        Some(Browser { family, program, snap })
    })
}

/// The snap name when `found` (the program on `PATH`) is a snap. Snap's own
/// launchers in `/snap/bin` are symlinks to `/usr/bin/snap`, which starts the
/// snap named after the link; a program that resolves into `/snap/` is a snap
/// too. The name is the program's own file name (`/snap/bin/firefox` → `firefox`).
pub fn snap_name(found: &Path, resolved: &Path) -> Option<String> {
    if resolved != Path::new("/usr/bin/snap") && !resolved.starts_with("/snap") {
        return None;
    }
    found.file_name().map(|name| name.to_string_lossy().into_owned())
}

/// Whether `/snap/bin` has a launcher called `name`.
pub fn in_snap_bin(name: &str) -> bool {
    Path::new(SNAP_BIN).join(name).is_file()
}

/// Finds a program on the `PATH`, as the shell would.
pub fn path_lookup(name: &str) -> Option<PathBuf> {
    search_path(std::env::var_os("PATH").as_deref(), name)
}

/// The first executable file called `name` in the directories of `path`.
/// Relative entries (`.`, an empty entry) are skipped: they resolve against the
/// app's working directory, where a planted program would then be started.
fn search_path(path: Option<&OsStr>, name: &str) -> Option<PathBuf> {
    std::env::split_paths(path?).filter(|dir| dir.is_absolute()).map(|dir| dir.join(name)).find(|candidate| {
        std::fs::metadata(candidate).is_ok_and(|meta| meta.is_file() && meta.permissions().mode() & 0o111 != 0)
    })
}

/// Where the throwaway profile goes: in the app's own data directory, or for a
/// snap in the snap's `common` directory, the one place under the home
/// directory a confined snap may write to that isn't per snap revision.
pub fn profile_dir(browser: &Browser, app_data: &Path, home: &Path) -> PathBuf {
    match &browser.snap {
        Some(snap) => home.join("snap").join(snap).join("common/sidekick-login"),
        None => app_data.join("kick-login-profile"),
    }
}

/// Arguments that start the browser on our profile with the login page. Both
/// families start a separate instance even when the user's own browser of the
/// same kind is running: Chromium because the profile directory differs,
/// Firefox because of `--no-remote`. The login never ends up as a tab in the
/// user's own session.
pub fn launch_args(browser: &Browser, profile: &Path, url: &str) -> Vec<String> {
    let profile = profile.display();
    match browser.family {
        Family::Chromium => vec![
            format!("--user-data-dir={profile}"),
            format!("--app={url}"),
            "--no-first-run".into(),
            "--no-default-browser-check".into(),
            // Cookies are then encrypted with a fixed key we can undo, instead of one
            // kept in the user's keyring.
            "--password-store=basic".into(),
            "--disable-sync".into(),
            "--window-size=480,760".into(),
        ],
        Family::Firefox => vec![
            "--no-remote".into(),
            "--profile".into(),
            profile.to_string(),
            "--new-window".into(),
            url.into(),
        ],
    }
}

/// Arguments that open another page in the instance already running on our
/// profile. Firefox leaves out `--no-remote` here, so the page is handed to
/// that instance instead of failing because the profile is in use.
pub fn open_more_args(browser: &Browser, profile: &Path, url: &str) -> Vec<String> {
    let profile = profile.display();
    match browser.family {
        Family::Chromium => vec![format!("--user-data-dir={profile}"), format!("--app={url}")],
        Family::Firefox => vec!["--profile".into(), profile.to_string(), "--new-tab".into(), url.into()],
    }
}

/// `user.js` for the Firefox profile: no welcome pages, default-browser prompt,
/// telemetry notice or session restore in front of the login page.
pub fn firefox_user_js() -> &'static str {
    concat!(
        "user_pref(\"browser.aboutwelcome.enabled\", false);\n",
        "user_pref(\"browser.startup.homepage_override.mstone\", \"ignore\");\n",
        "user_pref(\"startup.homepage_welcome_url\", \"\");\n",
        "user_pref(\"browser.shell.checkDefaultBrowser\", false);\n",
        "user_pref(\"datareporting.policy.dataSubmissionEnabled\", false);\n",
        "user_pref(\"toolkit.telemetry.reportingpolicy.firstRun\", false);\n",
        "user_pref(\"browser.sessionstore.resume_from_crash\", false);\n",
    )
}

/// The kick.com `session_token` from our profile's cookie store, `None` while
/// there is none (also before the browser has created the store).
///
/// The running browser holds the database open and keeps recent writes in its
/// `-wal` file, so the database is read from a copy (see `copy_database`): the
/// browser's files are never opened.
pub fn read_session_cookie(family: Family, profile: &Path) -> std::io::Result<Option<String>> {
    let db = match family {
        Family::Firefox => profile.join("cookies.sqlite"),
        Family::Chromium => profile.join("Default").join("Cookies"),
    };
    if !db.is_file() {
        return Ok(None);
    }
    let copy_dir = copy_database(&db, profile)?;
    let copy = copy_dir.path().join(COPY_NAME);
    let conn = Connection::open_with_flags(&copy, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(std::io::Error::other)?;
    let token = match family {
        Family::Firefox => conn
            .query_row(
                "SELECT value FROM moz_cookies WHERE name='session_token' AND (host='kick.com' OR host='.kick.com') \
                 ORDER BY lastAccessed DESC LIMIT 1",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional(),
        Family::Chromium => read_chromium_cookie(&conn),
    };
    token.map(|t| t.filter(|t| !t.is_empty())).map_err(std::io::Error::other)
}

/// The file name of the database inside the copy directory.
const COPY_NAME: &str = "cookies";

/// Copies the cookie database `db`, with its `-wal` and `-shm` when present,
/// into a new directory inside `profile`, removed again when the returned value
/// is dropped. The copy holds the session token, so it stays private (directory
/// 0700, files 0600) and inside the profile: should the app die before the drop
/// (release builds abort on panic), it is deleted together with the profile
/// instead of lingering in `/tmp`.
fn copy_database(db: &Path, profile: &Path) -> std::io::Result<tempfile::TempDir> {
    let dir = tempfile::Builder::new()
        .prefix(".sidekick-cookie-copy-")
        .permissions(std::fs::Permissions::from_mode(0o700))
        .tempdir_in(profile)?;
    for suffix in ["", "-wal", "-shm"] {
        let mut source = db.as_os_str().to_owned();
        source.push(suffix);
        let source = PathBuf::from(source);
        if suffix.is_empty() || source.is_file() {
            let target = dir.path().join(format!("{COPY_NAME}{suffix}"));
            std::fs::copy(&source, &target)?;
            std::fs::set_permissions(&target, std::fs::Permissions::from_mode(0o600))?;
        }
    }
    Ok(dir)
}

fn read_chromium_cookie(conn: &Connection) -> rusqlite::Result<Option<String>> {
    // Either column may be NULL, and `encrypted_value` text instead of a blob in an
    // odd database; anything but a blob counts as no encrypted value.
    let Some((value, encrypted)) = conn
        .query_row(
            "SELECT value, encrypted_value FROM cookies WHERE name='session_token' AND host_key IN ('kick.com','.kick.com') \
             ORDER BY last_access_utc DESC LIMIT 1",
            [],
            |row| {
                let encrypted = match row.get::<_, rusqlite::types::Value>(1)? {
                    rusqlite::types::Value::Blob(blob) => blob,
                    _ => Vec::new(),
                };
                Ok((row.get::<_, Option<String>>(0)?.unwrap_or_default(), encrypted))
            },
        )
        .optional()?
    else {
        return Ok(None);
    };
    if !value.is_empty() {
        return Ok(Some(value));
    }
    if encrypted.is_empty() {
        return Ok(None);
    }
    // The version is stored as text; a database without it is treated as the oldest format.
    let meta_version = conn
        .query_row("SELECT CAST(value AS INTEGER) FROM meta WHERE key='version'", [], |row| row.get::<_, i64>(0))
        .optional()?
        .unwrap_or(0);
    Ok(decrypt_chromium(&encrypted, u32::try_from(meta_version).unwrap_or(0)))
}

/// Decrypts a Chromium cookie value stored with the basic password store
/// (`v10`): AES-128-CBC under a key derived from the fixed password `peanuts`.
/// Since cookie database version 24 the plaintext starts with the SHA-256 of
/// the cookie's host, which is dropped. Any other format gives `None`.
fn decrypt_chromium(blob: &[u8], meta_version: u32) -> Option<String> {
    let ciphertext = blob.strip_prefix(b"v10")?;
    let mut key = [0u8; 16];
    pbkdf2::pbkdf2_hmac::<sha1::Sha1>(b"peanuts", b"saltysalt", 1, &mut key);
    let mut buf = ciphertext.to_vec();
    let plain = cbc::Decryptor::<aes::Aes128>::new(&key.into(), &[b' '; 16].into())
        .decrypt_padded_mut::<Pkcs7>(&mut buf)
        .ok()?;
    let plain = if meta_version >= 24 { plain.get(32..)? } else { plain };
    String::from_utf8(plain.to_vec()).ok()
}

/// Removes the throwaway profiles an earlier run left behind (the app was
/// killed during a sign-in): ours and the one each snap candidate would use.
/// Called at app start, when no sign-in can be running.
pub fn remove_stale_profiles(app_data: &Path, home: &Path) {
    let snaps = CANDIDATES.iter().map(|(name, _)| Some(name.to_string()));
    for snap in std::iter::once(None).chain(snaps) {
        let browser = Browser { family: Family::Firefox, program: PathBuf::new(), snap };
        delete_profile(&profile_dir(&browser, app_data, home));
    }
}

fn delete_profile(profile: &Path) {
    match std::fs::remove_dir_all(profile) {
        Ok(()) => log::info!("sign-in: removed the browser profile {}", profile.display()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
        Err(e) => log::warn!("sign-in: could not remove the browser profile {}: {e}", profile.display()),
    }
}

/// A started browser, as far as the sign-in needs it. Behind a trait so the
/// tests can stand in a fake for the real process.
trait Running: Send {
    /// Whether the process has ended (the user closed the browser).
    fn exited(&mut self) -> bool;
    /// Asks the browser to quit (SIGTERM), so it closes like the user closed it.
    fn terminate(&mut self);
    /// Ends it at once (SIGKILL).
    fn kill(&mut self);
    /// Waits for it to end (reaps it).
    fn wait(&mut self) -> std::io::Result<std::process::ExitStatus>;
}

/// Starts a browser process.
trait Launcher: Sync {
    fn spawn(&self, program: &Path, args: &[String]) -> std::io::Result<Box<dyn Running>>;
}

/// The real launcher: a child process with no stdin and its output discarded.
struct System;

impl Launcher for System {
    fn spawn(&self, program: &Path, args: &[String]) -> std::io::Result<Box<dyn Running>> {
        // The host environment: with the AppImage's, the browser's launcher script dies on the bundled libraries.
        let child = crate::host_env::command(program)
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()?;
        Ok(Box::new(Process { child, done: false }))
    }
}

/// Both families stay the process we started: Firefox with `--no-remote
/// --profile` doesn't hand off to another instance, and Chromium hands off only
/// to one on the same user-data-dir, which our fresh profile rules out. So the
/// child ending means the browser window is gone.
struct Process {
    child: std::process::Child,
    /// Set once the child is reaped: its pid may then belong to another process
    /// and must not be signalled again.
    done: bool,
}

impl Running for Process {
    fn exited(&mut self) -> bool {
        if !self.done {
            // An error here means the child is gone as far as we can tell.
            self.done = !matches!(self.child.try_wait(), Ok(None));
        }
        self.done
    }

    fn terminate(&mut self) {
        if self.exited() {
            return;
        }
        if let Ok(pid) = libc::pid_t::try_from(self.child.id()) {
            // SAFETY: plain kill(2) on our own unreaped child.
            unsafe { libc::kill(pid, libc::SIGTERM) };
        }
    }

    fn kill(&mut self) {
        if !self.exited() {
            let _ = self.child.kill();
            let _ = self.child.wait();
            self.done = true;
        }
    }

    fn wait(&mut self) -> std::io::Result<std::process::ExitStatus> {
        let status = self.child.wait();
        self.done = true;
        status
    }
}

/// How long the browser gets to quit after SIGTERM before it is killed.
const QUIT_GRACE: Duration = Duration::from_secs(3);

/// The sign-in browser on its throwaway profile. The child sits behind a lock
/// because the OAuth step watches it for the user closing the browser while
/// also checking it before opening the approval page.
struct LoginBrowser {
    child: std::sync::Mutex<Box<dyn Running>>,
    profile: PathBuf,
}

impl LoginBrowser {
    fn exited(&self) -> bool {
        self.child.lock().expect("lock poisoned").exited()
    }

    /// Resolves when the user has closed the browser.
    async fn closed(&self) {
        while !self.exited() {
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    /// Opens `url` in the running sign-in browser: a short-lived second launch
    /// that hands the page to it. Once the user has closed the browser there is
    /// nothing to hand it to: the launch would start a new browser on the
    /// profile that nothing tracks or ends, so it is cancelled instead. The
    /// launch is reaped on a thread of its own; a failure only shows in the
    /// log, since the browser itself tells the user.
    fn open_more(&self, launcher: &dyn Launcher, browser: &Browser, url: &str) -> AppResult<()> {
        if self.exited() {
            log::info!("sign-in: the browser was closed before the authorization page could open");
            return Err(AppError::AuthCancelled);
        }
        let mut child = launcher
            .spawn(&browser.program, &open_more_args(browser, &self.profile, url))
            .map_err(|e| AppError::AuthFailed { message: format!("could not open the approval page: {e}") })?;
        log::info!("sign-in: opening the authorization page in the browser");
        std::thread::spawn(move || match child.wait() {
            Ok(status) if !status.success() => {
                log::warn!("sign-in: the browser did not take the authorization page ({status})")
            }
            Err(e) => log::warn!("sign-in: the browser did not take the authorization page: {e}"),
            Ok(_) => {}
        });
        Ok(())
    }

    /// Ends the browser and deletes its profile: SIGTERM, up to `QUIT_GRACE` to
    /// quit, then SIGKILL. The profile holds the session, so it goes in every case.
    async fn close(mut self) {
        let child = self.child.get_mut().expect("lock poisoned");
        if child.exited() {
            log::info!("sign-in: the browser was closed");
        } else {
            child.terminate();
            let deadline = Instant::now() + QUIT_GRACE;
            while !child.exited() && Instant::now() < deadline {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
            if child.exited() {
                log::info!("sign-in: the browser quit");
            } else {
                log::warn!("sign-in: the browser did not quit in time, killing it");
                child.kill();
            }
        }
        delete_profile(&self.profile);
    }
}

/// The step after the kick.com login: `oauth` (Kick's approval) with the
/// browser still open, then the browser closed and its profile deleted. A
/// browser the user closed in between cancels without starting `oauth`.
async fn authorize(login: LoginBrowser, oauth: impl AsyncFnOnce(&LoginBrowser) -> AppResult<()>) -> AppResult<()> {
    let result = if login.exited() {
        log::info!("sign-in: the browser was closed before the authorization");
        Err(AppError::AuthCancelled)
    } else {
        oauth(&login).await
    };
    login.close().await;
    result
}

/// Starts the browser on a fresh profile with the kick.com login page and waits
/// until the user is signed in there: until the profile has a `session_token`
/// that `validate` accepts (stores). Like the in-app flow, a token Kick rejected
/// (the guest session before login) is not asked about again. `abort`
/// resolving cancels (the app's Cancel button). On any error the browser is
/// closed and its profile deleted.
async fn start_session<V, F>(
    launcher: &dyn Launcher,
    browser: &Browser,
    profile: &Path,
    mut validate: V,
    timeout: Duration,
    abort: impl Future<Output = ()>,
) -> AppResult<LoginBrowser>
where
    V: FnMut(String) -> F,
    F: Future<Output = AppResult<bool>>,
{
    let failed = |what: &str, e: std::io::Error| AppError::AuthFailed { message: format!("could not {what}: {e}") };
    // A profile left by an earlier attempt; if it can't go, creating it below fails and says so.
    delete_profile(profile);
    if let Some(parent) = profile.parent() {
        std::fs::create_dir_all(parent).map_err(|e| failed("create the browser profile", e))?;
    }
    std::fs::DirBuilder::new().mode(0o700).create(profile).map_err(|e| failed("create the browser profile", e))?;
    if browser.family == Family::Firefox {
        if let Err(e) = std::fs::write(profile.join("user.js"), firefox_user_js()) {
            delete_profile(profile);
            return Err(failed("set up the browser profile", e));
        }
    }
    let child = match launcher.spawn(&browser.program, &launch_args(browser, profile, LOGIN_URL)) {
        Ok(child) => child,
        Err(e) => {
            delete_profile(profile);
            return Err(failed("start the browser", e));
        }
    };
    log::info!("sign-in: started {:?} browser {}", browser.family, browser.program.display());
    let login = LoginBrowser { child: std::sync::Mutex::new(child), profile: profile.to_path_buf() };
    let outcome = tokio::select! {
        outcome = wait_for_token(&login, browser.family, &mut validate, timeout) => outcome,
        () = abort => {
            log::info!("sign-in: cancelled in the app");
            Err(AppError::AuthCancelled)
        }
    };
    match outcome {
        Ok(()) => Ok(login),
        Err(e) => {
            login.close().await;
            Err(e)
        }
    }
}

async fn wait_for_token<V, F>(login: &LoginBrowser, family: Family, validate: &mut V, timeout: Duration) -> AppResult<()>
where
    V: FnMut(String) -> F,
    F: Future<Output = AppResult<bool>>,
{
    let deadline = Instant::now() + timeout;
    let mut rejected: Option<String> = None;
    loop {
        tokio::time::sleep(POLL_INTERVAL).await;
        if login.exited() {
            log::info!("sign-in: the browser was closed before signing in");
            return Err(AppError::AuthCancelled);
        }
        if Instant::now() > deadline {
            log::warn!("sign-in: timed out waiting for the kick.com sign-in");
            return Err(AppError::AuthTimeout);
        }
        let token = match read_session_cookie(family, &login.profile) {
            Ok(Some(token)) => token,
            Ok(None) => continue,
            // The browser may be mid-write; the next poll reads it again.
            Err(e) => {
                log::debug!("sign-in: could not read the browser's cookies yet: {e}");
                continue;
            }
        };
        if rejected.as_deref() == Some(token.as_str()) {
            continue;
        }
        log::info!("sign-in: found a kick.com session cookie in the browser profile");
        if !validate(token.clone()).await? {
            log::info!("sign-in: Kick does not accept that session yet (not signed in), waiting");
            rejected = Some(token);
            continue;
        }
        log::info!("sign-in: kick.com session stored");
        return Ok(());
    }
}

/// The whole sign-in in an installed browser: kick.com login (stores the website
/// session), then Kick's OAuth approval in the same browser. The browser is
/// closed and its profile deleted however it ends.
pub async fn sign_in_external(app: &AppHandle, state: &AppState, browser: Browser) -> AppResult<()> {
    // Cancel a sign-in already running, then wait until it has closed its
    // browser and deleted the profile, which this one reuses.
    let cancelled = crate::auth::cancellation(state);
    let _running = SIGN_IN.lock().await;
    let result = run(app, state, &browser, cancelled).await;
    focus_main(app);
    result
}

/// Held for a whole browser sign-in: there is one profile directory, so two
/// sign-ins must not overlap.
static SIGN_IN: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

async fn run(
    app: &AppHandle,
    state: &AppState,
    browser: &Browser,
    cancelled: tokio::sync::oneshot::Receiver<()>,
) -> AppResult<()> {
    let path_failed = |e: tauri::Error| AppError::AuthFailed { message: format!("no place for the browser profile: {e}") };
    let app_data = app.path().app_local_data_dir().map_err(path_failed)?;
    let home = app.path().home_dir().map_err(path_failed)?;
    let profile = profile_dir(browser, &app_data, &home);
    let validate = |token: String| async move { store_session(state, &token).await };
    // A newer sign-in replacing this one's sender (or `run_oauth` doing so later) also ends the wait.
    let abort = async {
        let _ = cancelled.await;
    };
    let login = start_session(&System, browser, &profile, validate, SIGN_IN_TIMEOUT, abort).await?;
    authorize(login, async |login: &LoginBrowser| {
        let open = |url: String| login.open_more(&System, browser, &url);
        crate::auth::run_oauth(app, state, open, login.closed()).await
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use aes::cipher::BlockEncryptMut;
    use rusqlite::Connection;

    fn lookup(found: &'static [&'static str]) -> impl Fn(&str) -> Option<PathBuf> {
        move |name| found.contains(&name).then(|| PathBuf::from(format!("/usr/bin/{name}")))
    }

    fn hex(s: &str) -> Vec<u8> {
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    }

    #[test]
    fn chromium_family_wins_over_firefox() {
        let no_snaps = |_: &str| false;
        assert_eq!(find_browser(lookup(&["firefox", "brave-browser"]), no_snaps).unwrap().family, Family::Chromium);
        assert_eq!(find_browser(lookup(&["firefox"]), no_snaps).unwrap().family, Family::Firefox);
        assert!(find_browser(lookup(&[]), no_snaps).is_none());
    }

    #[test]
    fn ubuntu_wrapper_scripts_start_the_snap() {
        // /usr/bin/firefox is found first on the PATH, but a /snap/bin/firefox exists.
        let b = find_browser(lookup(&["firefox"]), |name| name == "firefox").unwrap();
        assert_eq!(
            b,
            Browser { family: Family::Firefox, program: "/snap/bin/firefox".into(), snap: Some("firefox".into()) }
        );
        // A snap launcher of some other name changes nothing.
        let b = find_browser(lookup(&["firefox"]), |name| name == "chromium").unwrap();
        assert_eq!(b.program, PathBuf::from("/usr/bin/firefox"));
    }

    #[test]
    fn launch_args_use_our_profile_only() {
        let p = Path::new("/d/kick-login-profile");
        let chromium = Browser { family: Family::Chromium, program: "/usr/bin/chromium".into(), snap: None };
        assert_eq!(
            launch_args(&chromium, p, "https://kick.com/"),
            [
                "--user-data-dir=/d/kick-login-profile",
                "--app=https://kick.com/",
                "--no-first-run",
                "--no-default-browser-check",
                "--password-store=basic",
                "--disable-sync",
                "--window-size=480,760"
            ]
        );
        let firefox = Browser { family: Family::Firefox, program: "/usr/bin/firefox".into(), snap: None };
        assert_eq!(
            launch_args(&firefox, p, "https://kick.com/"),
            ["--no-remote", "--profile", "/d/kick-login-profile", "--new-window", "https://kick.com/"]
        );
    }

    #[test]
    fn more_pages_open_in_the_instance_on_our_profile() {
        let p = Path::new("/d/kick-login-profile");
        let chromium = Browser { family: Family::Chromium, program: "/usr/bin/chromium".into(), snap: None };
        assert_eq!(
            open_more_args(&chromium, p, "https://kick.com/x"),
            ["--user-data-dir=/d/kick-login-profile", "--app=https://kick.com/x"]
        );
        let firefox = Browser { family: Family::Firefox, program: "/usr/bin/firefox".into(), snap: None };
        assert_eq!(
            open_more_args(&firefox, p, "https://kick.com/x"),
            ["--profile", "/d/kick-login-profile", "--new-tab", "https://kick.com/x"]
        );
    }

    #[test]
    fn snap_browsers_get_a_profile_they_can_open() {
        let b = Browser { family: Family::Firefox, program: "/snap/bin/firefox".into(), snap: Some("firefox".into()) };
        assert_eq!(
            profile_dir(&b, Path::new("/home/u/.local/share/x"), Path::new("/home/u")),
            PathBuf::from("/home/u/snap/firefox/common/sidekick-login")
        );
        let b = Browser { family: Family::Firefox, program: "/usr/bin/firefox".into(), snap: None };
        assert_eq!(
            profile_dir(&b, Path::new("/home/u/.local/share/x"), Path::new("/home/u")),
            PathBuf::from("/home/u/.local/share/x/kick-login-profile")
        );
    }

    #[test]
    fn snap_is_recognised_from_the_resolved_path() {
        let found = Path::new("/snap/bin/firefox");
        assert_eq!(snap_name(found, Path::new("/usr/bin/snap")).as_deref(), Some("firefox"));
        let found = Path::new("/snap/bin/chromium");
        assert_eq!(snap_name(found, Path::new("/snap/chromium/3000/usr/lib/chromium/chrome")).as_deref(), Some("chromium"));
        let found = Path::new("/usr/bin/firefox");
        assert_eq!(snap_name(found, Path::new("/usr/lib/firefox/firefox")), None);
        // A path that merely contains "snap" further down is not a snap.
        assert_eq!(snap_name(found, Path::new("/opt/snapshots/firefox")), None);
    }

    #[test]
    fn path_search_needs_an_executable_file() {
        use std::os::unix::fs::PermissionsExt;
        let a = tempfile::tempdir().unwrap();
        let b = tempfile::tempdir().unwrap();
        std::fs::write(a.path().join("chromium"), "").unwrap();
        std::fs::set_permissions(a.path().join("chromium"), std::fs::Permissions::from_mode(0o644)).unwrap();
        std::fs::write(b.path().join("chromium"), "").unwrap();
        std::fs::set_permissions(b.path().join("chromium"), std::fs::Permissions::from_mode(0o755)).unwrap();
        std::fs::create_dir(a.path().join("firefox")).unwrap();
        let path = std::env::join_paths([a.path(), b.path()]).unwrap();
        assert_eq!(search_path(Some(&path), "chromium"), Some(b.path().join("chromium")));
        assert_eq!(search_path(Some(&path), "firefox"), None);
        assert_eq!(search_path(None, "chromium"), None);
    }

    #[test]
    fn path_search_skips_relative_directories() {
        use std::os::unix::fs::PermissionsExt;
        // A directory under the working directory, so its relative name does resolve.
        let a = tempfile::tempdir_in(".").unwrap();
        std::fs::write(a.path().join("chromium"), "").unwrap();
        std::fs::set_permissions(a.path().join("chromium"), std::fs::Permissions::from_mode(0o755)).unwrap();
        let relative = Path::new(a.path().file_name().unwrap());
        assert!(relative.join("chromium").is_file());
        let path = std::env::join_paths([relative]).unwrap();
        assert_eq!(search_path(Some(&path), "chromium"), None);
        let absolute = std::fs::canonicalize(a.path()).unwrap();
        let path = std::env::join_paths([relative, &absolute]).unwrap();
        assert_eq!(search_path(Some(&path), "chromium"), Some(absolute.join("chromium")));
    }

    #[test]
    fn firefox_prefs_skip_first_run() {
        let js = firefox_user_js();
        assert!(js.contains(r#"user_pref("browser.aboutwelcome.enabled", false);"#));
        assert!(js.contains(r#"user_pref("browser.startup.homepage_override.mstone", "ignore");"#));
        assert!(js.contains(r#"user_pref("browser.sessionstore.resume_from_crash", false);"#));
    }

    #[test]
    fn chromium_v10_decrypts_a_known_value() {
        // openssl enc -aes-128-cbc -K fd621fe5a2b402539dfa147ca9272778 -iv 20202020202020202020202020202020 <<< -n "test-session-token"
        let mut blob = b"v10".to_vec();
        blob.extend(hex("0dd0856085d08b85aee3d470355d8aacd91219b734c8b82701e274b0d117b968"));
        assert_eq!(decrypt_chromium(&blob, 23).as_deref(), Some("test-session-token"));
        assert_eq!(decrypt_chromium(b"v11xxxx", 23), None);
    }

    #[test]
    fn chromium_meta_24_drops_the_host_hash() {
        let mut plain = vec![0u8; 32];
        plain.extend(b"tok");
        let key = hex("fd621fe5a2b402539dfa147ca9272778");
        let mut buf = [0u8; 48];
        let encrypted = cbc::Encryptor::<aes::Aes128>::new_from_slices(&key, &[b' '; 16])
            .unwrap()
            .encrypt_padded_b2b_mut::<Pkcs7>(&plain, &mut buf)
            .unwrap();
        let mut blob = b"v10".to_vec();
        blob.extend_from_slice(encrypted);
        assert_eq!(decrypt_chromium(&blob, 24).as_deref(), Some("tok"));
    }

    fn firefox_fixture(dir: &Path) -> Connection {
        let db = Connection::open(dir.join("cookies.sqlite")).unwrap();
        db.execute_batch("CREATE TABLE moz_cookies (name TEXT, value TEXT, host TEXT, lastAccessed INTEGER);").unwrap();
        db
    }

    #[test]
    fn firefox_cookie_is_read() {
        let dir = tempfile::tempdir().unwrap();
        let db = firefox_fixture(dir.path());
        db.execute_batch(
            "INSERT INTO moz_cookies VALUES ('session_token', 'old', '.kick.com', 1);
             INSERT INTO moz_cookies VALUES ('session_token', 'abc', '.kick.com', 2);
             INSERT INTO moz_cookies VALUES ('session_token', 'other', '.example.com', 3);
             INSERT INTO moz_cookies VALUES ('kick_session', 'x', 'kick.com', 4);",
        )
        .unwrap();
        drop(db);
        assert_eq!(read_session_cookie(Family::Firefox, dir.path()).unwrap().as_deref(), Some("abc"));
    }

    #[test]
    fn reads_a_copy_with_its_wal() {
        let dir = tempfile::tempdir().unwrap();
        let db = firefox_fixture(dir.path());
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;").unwrap();
        db.execute("INSERT INTO moz_cookies VALUES ('session_token', 'in-wal', 'kick.com', 1)", []).unwrap();
        let wal = dir.path().join("cookies.sqlite-wal");
        let before = std::fs::read(&wal).unwrap();
        assert!(!before.is_empty());
        assert_eq!(read_session_cookie(Family::Firefox, dir.path()).unwrap().as_deref(), Some("in-wal"));
        assert_eq!(std::fs::read(&wal).unwrap(), before);
        drop(db);
    }

    #[test]
    fn chromium_cookie_is_read_plain_or_encrypted() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("Default")).unwrap();
        let db = Connection::open(dir.path().join("Default/Cookies")).unwrap();
        db.execute_batch(
            "CREATE TABLE meta (key LONGVARCHAR NOT NULL UNIQUE PRIMARY KEY, value LONGVARCHAR);
             INSERT INTO meta VALUES ('version', '23');
             CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, last_access_utc INTEGER);",
        )
        .unwrap();
        let mut blob = b"v10".to_vec();
        blob.extend(hex("0dd0856085d08b85aee3d470355d8aacd91219b734c8b82701e274b0d117b968"));
        db.execute("INSERT INTO cookies VALUES ('.kick.com', 'session_token', 'older', NULL, 1)", []).unwrap();
        db.execute("INSERT INTO cookies VALUES ('kick.com', 'session_token', '', ?1, 2)", [&blob]).unwrap();
        assert_eq!(read_session_cookie(Family::Chromium, dir.path()).unwrap().as_deref(), Some("test-session-token"));
        db.execute("UPDATE cookies SET value = 'plain' WHERE last_access_utc = 2", []).unwrap();
        assert_eq!(read_session_cookie(Family::Chromium, dir.path()).unwrap().as_deref(), Some("plain"));
    }

    #[test]
    fn chromium_plain_value_wins_over_a_missing_or_text_encrypted_value() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("Default")).unwrap();
        let db = Connection::open(dir.path().join("Default/Cookies")).unwrap();
        db.execute_batch(
            "CREATE TABLE cookies (host_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, last_access_utc INTEGER);
             INSERT INTO cookies VALUES ('kick.com', 'session_token', 'plain', NULL, 1);",
        )
        .unwrap();
        assert_eq!(read_session_cookie(Family::Chromium, dir.path()).unwrap().as_deref(), Some("plain"));
        db.execute("UPDATE cookies SET encrypted_value = 'text'", []).unwrap();
        assert_eq!(read_session_cookie(Family::Chromium, dir.path()).unwrap().as_deref(), Some("plain"));
        // No value at all: nothing, not an error (this fixture has no meta table either).
        db.execute("UPDATE cookies SET value = NULL", []).unwrap();
        assert_eq!(read_session_cookie(Family::Chromium, dir.path()).unwrap(), None);
    }

    #[test]
    fn the_copy_is_private_and_inside_the_profile() {
        use std::os::unix::fs::PermissionsExt;
        let profile = tempfile::tempdir().unwrap();
        let db = firefox_fixture(profile.path());
        db.execute_batch("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;").unwrap();
        db.execute("INSERT INTO moz_cookies VALUES ('session_token', 'x', 'kick.com', 1)", []).unwrap();
        let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
        let copy = copy_database(&profile.path().join("cookies.sqlite"), profile.path()).unwrap();
        assert_eq!(copy.path().parent(), Some(profile.path()));
        assert_eq!(mode(copy.path()), 0o700);
        for name in ["cookies", "cookies-wal", "cookies-shm"] {
            assert_eq!(mode(&copy.path().join(name)), 0o600, "{name}");
        }
        let copy_path = copy.path().to_path_buf();
        drop(copy);
        assert!(!copy_path.exists());
        drop(db);
    }

    #[test]
    fn missing_database_is_none() {
        assert_eq!(read_session_cookie(Family::Firefox, Path::new("/nonexistent")).unwrap(), None);
        assert_eq!(read_session_cookie(Family::Chromium, Path::new("/nonexistent")).unwrap(), None);
    }

    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::{Arc, Mutex};

    /// What a fake browser did, for the test to check afterwards.
    #[derive(Default)]
    struct Seen {
        args: Mutex<Vec<String>>,
        spawns: AtomicU32,
        terminated: AtomicBool,
    }

    /// A browser that after `cookie_after` polls writes a Firefox cookie store
    /// with a `session_token` into the profile, and from poll `exits_at_poll` on
    /// has exited (1: at once; 0: never by itself).
    struct FakeLauncher {
        exits_at_poll: u32,
        cookie_after: u32,
        seen: Arc<Seen>,
    }

    struct FakeRunning {
        exited: bool,
        exits_at_poll: u32,
        polls: AtomicU32,
        cookie_after: u32,
        profile: PathBuf,
        seen: Arc<Seen>,
    }

    impl Launcher for FakeLauncher {
        fn spawn(&self, _program: &Path, args: &[String]) -> std::io::Result<Box<dyn Running>> {
            *self.seen.args.lock().unwrap() = args.to_vec();
            self.seen.spawns.fetch_add(1, Ordering::Relaxed);
            let profile = PathBuf::from(&args[2]);
            Ok(Box::new(FakeRunning {
                exited: false,
                exits_at_poll: self.exits_at_poll,
                polls: AtomicU32::new(0),
                cookie_after: self.cookie_after,
                profile,
                seen: self.seen.clone(),
            }))
        }
    }

    impl Running for FakeRunning {
        fn exited(&mut self) -> bool {
            let poll = self.polls.fetch_add(1, Ordering::Relaxed) + 1;
            if self.exits_at_poll != 0 && poll >= self.exits_at_poll {
                self.exited = true;
            }
            if poll == self.cookie_after && !self.exited {
                let db = firefox_fixture(&self.profile);
                db.execute("INSERT INTO moz_cookies VALUES ('session_token', 'the-token', '.kick.com', 1)", []).unwrap();
            }
            self.exited
        }
        fn terminate(&mut self) {
            self.seen.terminated.store(true, Ordering::Relaxed);
            self.exited = true;
        }
        fn kill(&mut self) {
            self.exited = true;
        }
        fn wait(&mut self) -> std::io::Result<std::process::ExitStatus> {
            use std::os::unix::process::ExitStatusExt;
            self.exited = true;
            Ok(std::process::ExitStatus::from_raw(0))
        }
    }

    fn firefox() -> Browser {
        Browser { family: Family::Firefox, program: "/usr/bin/firefox".into(), snap: None }
    }

    #[tokio::test]
    async fn cancel_when_the_browser_exits_first() {
        let data = tempfile::tempdir().unwrap();
        let profile = data.path().join("kick-login-profile");
        let seen = Arc::new(Seen::default());
        let launcher = FakeLauncher { exits_at_poll: 1, cookie_after: 0, seen: seen.clone() };
        let validate = |_: String| async { panic!("there is no token to validate") };
        let result = start_session(&launcher, &firefox(), &profile, validate, Duration::from_secs(10), std::future::pending()).await;
        assert!(matches!(result, Err(AppError::AuthCancelled)));
        assert!(!profile.exists());
    }

    #[tokio::test]
    async fn a_token_in_the_profile_completes_the_session_step() {
        let data = tempfile::tempdir().unwrap();
        let profile = data.path().join("kick-login-profile");
        // A stale profile from an earlier run is replaced.
        std::fs::create_dir(&profile).unwrap();
        std::fs::write(profile.join("old"), "x").unwrap();
        let seen = Arc::new(Seen::default());
        let launcher = FakeLauncher { exits_at_poll: 0, cookie_after: 2, seen: seen.clone() };
        let stored = Arc::new(Mutex::new(Vec::new()));
        let validate = {
            let stored = stored.clone();
            move |token: String| {
                stored.lock().unwrap().push(token);
                async { Ok(true) }
            }
        };
        let login = start_session(&launcher, &firefox(), &profile, validate, Duration::from_secs(10), std::future::pending()).await.unwrap();
        assert_eq!(*stored.lock().unwrap(), ["the-token"]);
        assert_eq!(seen.args.lock().unwrap()[..3], ["--no-remote", "--profile", profile.to_str().unwrap()]);
        assert!(!profile.join("old").exists());
        assert_eq!(std::fs::read_to_string(profile.join("user.js")).unwrap(), firefox_user_js());
        assert_eq!(std::fs::metadata(&profile).unwrap().permissions().mode() & 0o777, 0o700);
        login.close().await;
        assert!(seen.terminated.load(Ordering::Relaxed));
        assert!(!profile.exists());
    }

    #[tokio::test]
    async fn a_rejected_token_keeps_waiting_until_the_timeout() {
        let data = tempfile::tempdir().unwrap();
        let profile = data.path().join("kick-login-profile");
        let seen = Arc::new(Seen::default());
        let launcher = FakeLauncher { exits_at_poll: 0, cookie_after: 1, seen: seen.clone() };
        let checks = Arc::new(AtomicU32::new(0));
        let validate = {
            let checks = checks.clone();
            move |_: String| {
                checks.fetch_add(1, Ordering::Relaxed);
                async { Ok(false) }
            }
        };
        let result = start_session(&launcher, &firefox(), &profile, validate, Duration::from_secs(2), std::future::pending()).await;
        assert!(matches!(result, Err(AppError::AuthTimeout)));
        // The same rejected token is asked about once, not on every poll.
        assert_eq!(checks.load(Ordering::Relaxed), 1);
        assert!(seen.terminated.load(Ordering::Relaxed));
        assert!(!profile.exists());
    }

    /// The session step completes on poll 2; the browser is closed from poll `exits_at_poll` on.
    async fn closed_before_the_approval(exits_at_poll: u32) {
        let data = tempfile::tempdir().unwrap();
        let profile = data.path().join("kick-login-profile");
        let seen = Arc::new(Seen::default());
        let launcher = FakeLauncher { exits_at_poll, cookie_after: 2, seen: seen.clone() };
        let validate = |_: String| async { Ok(true) };
        let login = start_session(&launcher, &firefox(), &profile, validate, Duration::from_secs(10), std::future::pending())
            .await
            .unwrap();
        let result = authorize(login, async |login: &LoginBrowser| login.open_more(&launcher, &firefox(), "https://id.kick.com/x")).await;
        assert!(matches!(result, Err(AppError::AuthCancelled)));
        assert_eq!(seen.spawns.load(Ordering::Relaxed), 1, "no second browser was launched");
        assert!(!profile.exists());
    }

    #[tokio::test]
    async fn a_browser_closed_after_the_session_step_launches_nothing() {
        // Closed before the approval step starts.
        closed_before_the_approval(3).await;
        // Closed just before the approval page is handed to it.
        closed_before_the_approval(4).await;
    }

    #[tokio::test]
    async fn cancel_in_the_app_closes_the_browser() {
        let data = tempfile::tempdir().unwrap();
        let profile = data.path().join("kick-login-profile");
        let seen = Arc::new(Seen::default());
        let launcher = FakeLauncher { exits_at_poll: 0, cookie_after: 0, seen: seen.clone() };
        let validate = |_: String| async { panic!("there is no token to validate") };
        let abort = tokio::time::sleep(Duration::from_millis(1000));
        let result = start_session(&launcher, &firefox(), &profile, validate, Duration::from_secs(10), abort).await;
        assert!(matches!(result, Err(AppError::AuthCancelled)));
        assert!(seen.terminated.load(Ordering::Relaxed));
        assert!(!profile.exists());
    }

    #[test]
    fn stale_profile_is_removed() {
        let data = tempfile::tempdir().unwrap();
        let home = tempfile::tempdir().unwrap();
        let ours = data.path().join("kick-login-profile");
        std::fs::create_dir(&ours).unwrap();
        std::fs::write(ours.join("cookies.sqlite"), "x").unwrap();
        let snap = home.path().join("snap/firefox/common/sidekick-login");
        std::fs::create_dir_all(&snap).unwrap();
        let neighbour = home.path().join("snap/firefox/common/other");
        std::fs::create_dir_all(&neighbour).unwrap();
        remove_stale_profiles(data.path(), home.path());
        assert!(!ours.exists());
        assert!(!snap.exists());
        assert!(neighbour.exists());
        // Nothing to remove is fine.
        remove_stale_profiles(data.path(), home.path());
    }
}

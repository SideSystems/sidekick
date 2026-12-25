//! Says in the log when a window's page did not come up. The user sees a black or empty window then, and nothing else in the
//! log tells why: the page writes its errors itself, once it runs.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use tauri::{Manager, Runtime, Webview};

/// Longer than a slow start takes (about 2 s), a dead network included: the page shows itself without one.
const PATIENCE: Duration = Duration::from_secs(10);

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Stage {
    /// The browser was told to load it.
    Loading,
    /// Its script runs; the loading screen is up.
    Running,
    /// The app, or its error screen, is on screen.
    Shown,
}

struct Page {
    load: u32,
    since: Instant,
    stage: Stage,
}

/// The latest load of each window's page.
#[derive(Default)]
struct Pages {
    loads: u32,
    pages: HashMap<String, Page>,
}

impl Pages {
    /// A load began. Returns its number, for `missing`.
    fn started(&mut self, label: &str) -> u32 {
        self.loads += 1;
        self.pages.insert(label.to_owned(), Page { load: self.loads, since: Instant::now(), stage: Stage::Loading });
        self.loads
    }

    /// Returns how long the load took so far.
    fn reached(&mut self, label: &str, stage: Stage) -> Option<Duration> {
        let page = self.pages.get_mut(label)?;
        page.stage = stage;
        Some(page.since.elapsed())
    }

    /// Where load number `load` is stuck. `None` once it is shown or another load replaced it.
    fn missing(&self, label: &str, load: u32) -> Option<Stage> {
        self.pages.get(label).filter(|page| page.load == load && page.stage != Stage::Shown).map(|page| page.stage)
    }
}

static PAGES: LazyLock<Mutex<Pages>> = LazyLock::new(Mutex::default);

fn pages() -> MutexGuard<'static, Pages> {
    PAGES.lock().unwrap_or_else(|e| e.into_inner())
}

/// One of the app's own pages begins to load in `webview`.
pub fn started<R: Runtime>(webview: &Webview<R>) {
    let label = webview.label().to_owned();
    let app = webview.app_handle().clone();
    let load = pages().started(&label);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(PATIENCE).await;
        let Some(stage) = pages().missing(&label, load) else { return };
        if app.get_webview_window(&label).is_none() {
            return;
        }
        let secs = PATIENCE.as_secs();
        if stage == Stage::Loading {
            log::warn!("page '{label}': did not load in {secs} s, the window is empty");
        } else {
            log::warn!("page '{label}': runs, but still shows only the loading screen after {secs} s");
        }
    });
}

/// The page tells how far it got: its script runs, or (`shown`) it has something on screen.
#[tauri::command]
pub fn page_stage<R: Runtime>(webview: Webview<R>, shown: bool) {
    let label = webview.label();
    let took = pages().reached(label, if shown { Stage::Shown } else { Stage::Running });
    if let (true, Some(took)) = (shown, took) {
        log::info!("page '{label}': on screen after {:.1} s", took.as_secs_f64());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_page_that_never_runs_and_one_that_never_shows_are_told_apart() {
        let mut pages = Pages::default();
        let main = pages.started("main");
        assert_eq!(pages.missing("main", main), Some(Stage::Loading));
        pages.reached("main", Stage::Running);
        assert_eq!(pages.missing("main", main), Some(Stage::Running));
        assert!(pages.reached("main", Stage::Shown).is_some());
        assert_eq!(pages.missing("main", main), None);
    }

    #[test]
    fn a_reload_starts_over_and_silences_the_old_check() {
        let mut pages = Pages::default();
        let first = pages.started("main");
        pages.reached("main", Stage::Shown);
        let second = pages.started("main");
        assert_eq!(pages.missing("main", first), None);
        assert_eq!(pages.missing("main", second), Some(Stage::Loading));
        assert_eq!(pages.missing("sidechat", second), None);
    }
}

//! What happens when a window's WebKit web process dies (Linux). WebKitGTK leaves the view blank: the page, its scripts and
//! the whole UI are gone, while the native mpv video under the main window keeps drawing and playing. So: stop the native
//! player (no audio under a dead page) and reload the page, which comes back on the same route and reopens the stream the
//! normal way. A process that keeps dying is reloaded at most `MAX_RELOADS` times in `RELOAD_WINDOW`, then left down with an
//! error in the log, so a crash loop cannot spin the CPU.

use std::collections::VecDeque;
use std::time::{Duration, Instant};

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub const MAX_RELOADS: usize = 3;
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub const RELOAD_WINDOW: Duration = Duration::from_secs(300);

/// At most `max` reloads in any `window`.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct RecoveryBudget {
    max: usize,
    window: Duration,
    hits: VecDeque<Instant>,
}

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
impl RecoveryBudget {
    pub fn new(max: usize, window: Duration) -> Self {
        Self { max, window, hits: VecDeque::new() }
    }

    /// Whether a reload at `now` is within the budget; counts it when it is.
    pub fn allow(&mut self, now: Instant) -> bool {
        while self.hits.front().is_some_and(|&h| now.saturating_duration_since(h) >= self.window) {
            self.hits.pop_front();
        }
        if self.hits.len() >= self.max {
            return false;
        }
        self.hits.push_back(now);
        true
    }
}

/// The handler for `web-process-terminated` (GTK main thread).
#[cfg(target_os = "linux")]
pub fn on_terminated(webview: &webkit2gtk::WebView, reason: webkit2gtk::WebProcessTerminationReason, label: &str) {
    use std::cell::RefCell;
    use std::collections::HashMap;
    use webkit2gtk::{WebProcessTerminationReason, WebViewExt};

    thread_local! {
        static BUDGETS: RefCell<HashMap<String, RecoveryBudget>> = RefCell::new(HashMap::new());
    }

    log::warn!("webview '{label}': web process terminated ({reason:?})");
    if matches!(reason, WebProcessTerminationReason::TerminatedByApi) {
        return;
    }
    if label == "main" {
        crate::native_player::stop_for_dead_page();
    }
    let allowed = BUDGETS.with(|b| {
        b.borrow_mut()
            .entry(label.to_owned())
            .or_insert_with(|| RecoveryBudget::new(MAX_RELOADS, RELOAD_WINDOW))
            .allow(Instant::now())
    });
    if allowed {
        webview.reload();
        log::info!("webview '{label}': reloaded after crash");
    } else {
        log::error!("webview '{label}': crashed {MAX_RELOADS} times in 5 min; not reloading");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, Instant};

    #[test]
    fn recovery_budget_allows_three_per_five_minutes() {
        let t0 = Instant::now();
        let mut budget = RecoveryBudget::new(MAX_RELOADS, RELOAD_WINDOW);
        assert!(budget.allow(t0));
        assert!(budget.allow(t0 + Duration::from_secs(1)));
        assert!(budget.allow(t0 + Duration::from_secs(2)));
        assert!(!budget.allow(t0 + Duration::from_secs(3)));
        assert!(budget.allow(t0 + Duration::from_secs(301)));
    }
}

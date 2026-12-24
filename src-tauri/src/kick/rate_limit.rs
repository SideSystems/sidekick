//! Keeps reads within what Kick's edge lets through: the wait after a 429, and the spacing between reads.

use super::request::Api;

/// When Kick answers 429 it limits the host, not one route. Reads to that host then wait here instead of piling more requests on it
/// (every retry while limited only extends the limit): per host, `(wait until, 429s in a row)`. kick.com and web.kick.com are limited
/// apart, so a 429 from one does not hold the other.
pub(super) static COOLDOWN: [std::sync::Mutex<(Option<std::time::Instant>, u32)>; 4] = [const { std::sync::Mutex::new((None, 0)) }; 4];

pub(super) const COOLDOWN_BASE_SECS: u64 = 5;
pub(super) const COOLDOWN_MAX_SECS: u64 = 30;

pub(super) fn host_index(api: Api) -> usize {
    match api {
        Api::Official => 0,
        Api::Web => 1,
        Api::WebApp => 2,
        Api::Search => 3,
    }
}

/// Whole seconds of waiting left on this host (rounded up), or `None` when reads may go out.
pub(super) fn cooldown_left(api: Api) -> Option<u64> {
    let until = COOLDOWN[host_index(api)].lock().ok()?.0?;
    let left = until.checked_duration_since(std::time::Instant::now())?;
    Some(left.as_secs() + 1)
}

/// Starts the host's wait after a 429: at least 5 s, doubling for each 429 in a row up to 30 s, and at least Kick's `Retry-After`
/// if it sent a longer one (edge 429s often send `Retry-After: 1`, which would otherwise re-hit the same sliding window every second).
/// A 429 that was already in flight when the wait began does not stretch it.
pub(super) fn note_rate_limited(api: Api, retry_after: Option<u64>) {
    let Ok(mut cooldown) = COOLDOWN[host_index(api)].lock() else { return };
    let now = std::time::Instant::now();
    if cooldown.0.is_some_and(|until| until > now) {
        return;
    }
    cooldown.1 = (cooldown.1 + 1).min(3);
    let backoff = COOLDOWN_BASE_SECS << (cooldown.1 - 1);
    let secs = retry_after.unwrap_or(0).max(backoff).clamp(1, COOLDOWN_MAX_SECS);
    cooldown.0 = Some(now + std::time::Duration::from_secs(secs));
    if let Ok(mut next) = NEXT_READ[host_index(api)].lock() {
        *next = None;
    }
}

/// A read got through: the limit is over, the next 429 starts again from the short wait.
pub(super) fn note_read_ok(api: Api) {
    if let Ok(mut cooldown) = COOLDOWN[host_index(api)].lock() {
        cooldown.1 = 0;
    }
}

/// Kick's edge answers a burst (a channel page opening asks five or six things at once) with 429s within milliseconds.
/// Reads to the website hosts leave in turn this far apart instead, with at most two in flight per host.
pub(super) static NEXT_READ: [std::sync::Mutex<Option<std::time::Instant>>; 4] = [const { std::sync::Mutex::new(None) }; 4];

pub(super) const READ_SPACING: std::time::Duration = std::time::Duration::from_millis(150);
pub(super) const MAX_CONCURRENT_WEB_READS: usize = 2;

pub(super) static WEB_READ_GATE: [tokio::sync::Semaphore; 2] = [
    tokio::sync::Semaphore::const_new(MAX_CONCURRENT_WEB_READS),
    tokio::sync::Semaphore::const_new(MAX_CONCURRENT_WEB_READS),
];

pub(super) fn web_gate_index(api: Api) -> Option<usize> {
    match api {
        Api::Web => Some(0),
        Api::WebApp => Some(1),
        Api::Official | Api::Search => None,
    }
}

/// How long this read waits for its turn; reserves the turn at once, so reads in flight queue in order.
pub(super) fn reserve_read_slot(api: Api) -> std::time::Duration {
    if !matches!(api, Api::Web | Api::WebApp) {
        return std::time::Duration::ZERO;
    }
    let Ok(mut next) = NEXT_READ[host_index(api)].lock() else { return std::time::Duration::ZERO };
    let now = std::time::Instant::now();
    let slot = next.filter(|at| *at > now).unwrap_or(now);
    *next = Some(slot + READ_SPACING);
    slot - now
}

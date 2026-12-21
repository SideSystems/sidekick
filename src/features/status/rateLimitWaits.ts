import type { Query, QueryCache } from "@tanstack/react-query";
import { toKickError } from "@/kick/errors";

export type RateLimitState = "limited" | "loaded" | "gone";

/** A wait on Kick's 429 outside the query cache (the chat history retries on its own timers). */
type Wait = { outcome: "loaded" | "gone" | null };

const waits = new Set<Wait>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

/**
 * Marks something as waiting out a 429 until the returned function is called: with true once it loaded, false when it was
 * given up or abandoned. Calls after the first do nothing.
 */
export function waitOutRateLimit(): (loaded: boolean) => void {
  const wait: Wait = { outcome: null };
  waits.add(wait);
  notify();
  return (loaded) => {
    if (wait.outcome) return;
    wait.outcome = loaded ? "loaded" : "gone";
    notify();
    waits.delete(wait);
  };
}

/** Shown on screen: a query nobody observes any more (switched past) neither holds the toast nor decides its end. */
const observed = (query: Query) => query.getObserversCount() > 0;

/** Waiting out Kick's 429: the query failed with rate_limited and is still retrying. */
function isRateLimited(query: Query): boolean {
  const reason = query.state.fetchFailureReason;
  return observed(query) && query.state.fetchStatus === "fetching" && reason != null && toKickError(reason).kind === "rate_limited";
}

/**
 * Calls `onChange("limited")` while anything shown waits out a 429, then once all of it is done: "loaded" when something
 * that waited came through and nothing shown failed, "gone" otherwise (it failed, or the user switched away).
 */
export function watchRateLimits(cache: QueryCache, onChange: (state: RateLimitState) => void): () => void {
  const waited = new Set<Query>();
  /** This watcher's own record of the waits: a settled wait leaves the shared set, but its outcome still counts here. */
  const seen = new Set<Wait>();
  const check = () => {
    const limited = cache.getAll().filter(isRateLimited);
    for (const query of limited) waited.add(query);
    for (const wait of waits) seen.add(wait);
    if (waited.size === 0 && seen.size === 0) return;
    const shown = [...waited].filter(observed);
    if (limited.length > 0 || [...seen].some((w) => w.outcome === null) || shown.some((q) => q.state.fetchStatus === "fetching")) {
      onChange("limited");
      return;
    }
    const loaded =
      (shown.some((q) => q.state.status === "success") || [...seen].some((w) => w.outcome === "loaded")) &&
      !shown.some((q) => q.state.status === "error");
    waited.clear();
    seen.clear();
    onChange(loaded ? "loaded" : "gone");
  };
  listeners.add(check);
  const unsubscribe = cache.subscribe(check);
  return () => {
    listeners.delete(check);
    unsubscribe();
  };
}

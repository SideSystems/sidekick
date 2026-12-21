import { invoke } from "@tauri-apps/api/core";

/**
 * Sends the WebView's errors and warnings into the app log (one file with the
 * Rust side, secrets masked there). Anything that goes wrong on a user's
 * machine can then be read from, or sent as, the diagnostics report.
 */
type Level = "error" | "warn" | "info";

/** A runaway loop must not flood the log file. */
const WINDOW_MS = 10_000;
const MAX_PER_WINDOW = 40;
let windowStart = 0;
let sentInWindow = 0;
let dropped = 0;

function describe(value: unknown): string {
  if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export function logToFile(level: Level, ...parts: unknown[]): void {
  const now = Date.now();
  if (now - windowStart > WINDOW_MS) {
    if (dropped > 0) void send("warn", `${dropped} log lines dropped (too many at once)`);
    windowStart = now;
    sentInWindow = 0;
    dropped = 0;
  }
  if (sentInWindow >= MAX_PER_WINDOW) {
    dropped += 1;
    return;
  }
  sentInWindow += 1;
  void send(level, parts.map(describe).join(" "));
}

/**
 * A step worth having in a report: what the user did, or what state the app was in when something went
 * wrong. Never put chat text or tokens in it (names, ids and counts are fine).
 */
export function logInfo(...parts: unknown[]): void {
  logToFile("info", ...parts);
}

function send(level: Level, message: string): Promise<void> {
  // Never let logging itself raise: it runs inside error handlers.
  return invoke<void>("log_frontend", { level, message }).catch(() => undefined);
}

/** Call once at startup. */
export function installLogging(): void {
  for (const level of ["error", "warn"] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      logToFile(level, ...args);
    };
  }
  window.addEventListener("error", (event) => {
    logToFile("error", "uncaught:", event.error ?? event.message, event.filename ? `(${event.filename}:${event.lineno})` : "");
  });
  window.addEventListener("unhandledrejection", (event) => {
    logToFile("error", "unhandled rejection:", event.reason);
  });
}

import { load, type Store } from "@tauri-apps/plugin-store";
import type { z } from "zod";

const STORE_FILE = "app-state.json";
const SAVE_DEBOUNCE_MS = 400;

let storePromise: Promise<Store> | null = null;
/** One-shot startup cache populated by `preloadPersisted()` via a single `entries()` IPC call. */
let initialSnapshot: Map<string, unknown> | null = null;

function store(): Promise<Store> {
  storePromise ??= load(STORE_FILE, { autoSave: SAVE_DEBOUNCE_MS, defaults: {} });
  return storePromise;
}

/** Loads all keys in one IPC call before startup readers run; call `finishPersistedPreload()` once boot completes. */
export async function preloadPersisted(): Promise<void> {
  try {
    const entries = await (await store()).entries<unknown>();
    initialSnapshot = new Map(entries);
  } catch {
    initialSnapshot = null;
  }
}

export function finishPersistedPreload(): void {
  initialSnapshot = null;
}

/** Reads a value and validates it; corrupt or outdated data yields `undefined`. */
export async function readPersisted<T>(key: string, schema: z.ZodType<T>): Promise<T | undefined> {
  const raw = initialSnapshot !== null ? initialSnapshot.get(key) : await (await store()).get<unknown>(key);
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/** What this window last wrote under each key, so its own write coming back as a change is not taken for another window's. */
const ownWrites = new Map<string, string>();

/** JSON with object keys sorted: the value comes back from the native side with its keys in another order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );

export async function writePersisted(key: string, value: unknown): Promise<void> {
  if (initialSnapshot !== null) initialSnapshot.set(key, value);
  ownWrites.set(key, canonical(value));
  await (await store()).set(key, value);
}

/** Writes everything to disk now instead of after the usual short wait: for when the app is about to exit. */
export async function flushPersisted(): Promise<void> {
  await (await store()).save();
}

/**
 * Calls `apply` whenever another window (the popped-out chat, or the main window from there) saves a new value under
 * `key`. Both windows share the file and each saves its whole state, so without this one would write back stale state
 * over what the other saved. `apply` only sets the state: it must not save it again.
 */
export function followPersisted<T>(key: string, schema: z.ZodType<T>, apply: (value: T) => void): void {
  void store()
    .then((s) =>
      s.onKeyChange<unknown>(key, (raw) => {
        if (raw === undefined || ownWrites.get(key) === canonical(raw)) return;
        const parsed = schema.safeParse(raw);
        if (parsed.success) apply(parsed.data);
      }),
    )
    .catch(() => undefined);
}

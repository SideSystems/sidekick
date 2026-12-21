import { z } from "zod";
import { call } from "@/lib/ipc";
import { readPersisted, writePersisted } from "@/lib/persist";
import { useSettings } from "@/features/settings/settings";

const ID_KEY = "installId";
const LAST_PING_KEY = "telemetryLastPing";
const PING_EVERY_MS = 4 * 60 * 60 * 1000;

/** Pings at start and every 4 hours while the app runs; returns the stop function. */
export function startTelemetry(): () => void {
  void pingTelemetry();
  const interval = setInterval(() => void pingTelemetry(), PING_EVERY_MS);
  return () => clearInterval(interval);
}

/** Anonymous install counter: a random id and the version, at most every 4 hours. See server/api/ping.js. */
async function pingTelemetry(): Promise<void> {
  if (!useSettings.getState().telemetry) return;
  try {
    const last = (await readPersisted(LAST_PING_KEY, z.number())) ?? 0;
    if (Date.now() - last < PING_EVERY_MS - 60_000) return;
    let id = await readPersisted(ID_KEY, z.string().uuid());
    if (!id) {
      id = crypto.randomUUID();
      await writePersisted(ID_KEY, id);
    }
    await call("telemetry_ping", { id });
    await writePersisted(LAST_PING_KEY, Date.now());
  } catch {
    // Counting installs is never worth an error: try again at the next start.
  }
}

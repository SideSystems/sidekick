import { z } from "zod";
import { logInfo } from "@/lib/logger";
import { flushPersisted, readPersisted, writePersisted } from "@/lib/persist";

const STORAGE_KEY = "resume-after-update";
/** A note older than this is not about the update that was just run (the installer failed, or the app was started much later). */
const MAX_AGE_MS = 15 * 60_000;

const ResumeSchema = z.object({ hash: z.string().max(300), at: z.number() });

/** Whether the saved place is worth going back to: it is a real page, recent, and the app did not start somewhere of its own. */
export function placeToResume(saved: { hash: string; at: number } | undefined, currentHash: string, now: number): string | null {
  if (!saved || now - saved.at > MAX_AGE_MS || now < saved.at) return null;
  if (currentHash !== "" && currentHash !== "#" && currentHash !== "#/") return null;
  return saved.hash.startsWith("#/") && saved.hash !== "#/" ? saved.hash : null;
}

/** Just before the installer takes over: remember the page the viewer is on, so the updated app can open it again. */
export async function rememberPlace(): Promise<void> {
  try {
    await writePersisted(STORAGE_KEY, { hash: window.location.hash, at: Date.now() });
    await flushPersisted();
  } catch {
    // Without it the app simply opens at home.
  }
}

/** At start, before the first page is drawn: opens the page the viewer was on when the update was installed, once. */
export async function resumeAfterUpdate(): Promise<void> {
  const saved = await readPersisted(STORAGE_KEY, ResumeSchema).catch(() => undefined);
  if (saved === undefined) return;
  // Used up either way, so it can never bring anyone back to an old place later.
  await writePersisted(STORAGE_KEY, null).catch(() => undefined);
  const place = placeToResume(saved, window.location.hash, Date.now());
  if (place) {
    logInfo(`update: back to ${place}`);
    window.location.hash = place;
  }
}

import { create } from "zustand";
import { z } from "zod";
import { logInfo } from "@/lib/logger";
import { readPersisted, writePersisted } from "@/lib/persist";

const STORAGE_KEY = "onboarding-seen";

/** Whether the setup tour is on screen. */
export const useOnboarding = create<{ open: boolean }>(() => ({ open: false }));

let checked = false;

/** The first time the app opens (and for everyone who has not seen it yet), the setup tour opens. Once seen it stays closed. */
export async function checkOnboarding(): Promise<void> {
  if (checked) return;
  checked = true;
  try {
    const seen = await readPersisted(STORAGE_KEY, z.boolean());
    if (seen !== true) {
      logInfo("onboarding: opened (not seen yet)");
      useOnboarding.setState({ open: true });
    }
  } catch (error) {
    logInfo(`onboarding: skipped (${error instanceof Error ? error.message : String(error)})`);
  }
}

/** Settings → About: the tour again. */
export function openOnboarding(): void {
  useOnboarding.setState({ open: true });
}

/** Finished or skipped: either way it is not shown again by itself. */
export function closeOnboarding(): void {
  useOnboarding.setState({ open: false });
  void writePersisted(STORAGE_KEY, true).catch(() => undefined);
}

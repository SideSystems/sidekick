import { create } from "zustand";
import { z } from "zod";
import { logInfo } from "@/lib/logger";
import { readPersisted, writePersisted } from "@/lib/persist";
import type { Language } from "@/i18n";
import { updateSettings } from "./settings";

const STORAGE_KEY = "language-asked";

/** Whether the language question is on screen. */
export const useLanguageDialog = create<{ open: boolean }>(() => ({ open: false }));

let checked = false;

/** The first start with the languages (and for everyone who has not answered yet), the question opens. Once answered it stays closed. */
export async function checkLanguageDialog(): Promise<void> {
  if (checked) return;
  checked = true;
  try {
    if ((await readPersisted(STORAGE_KEY, z.boolean())) !== true) {
      logInfo("language: asking (not answered yet)");
      useLanguageDialog.setState({ open: true });
    }
  } catch (error) {
    logInfo(`language: not asking (${error instanceof Error ? error.message : String(error)})`);
  }
}

/** The answer: the language is set and the question is not asked again. */
export function chooseLanguage(language: Language): void {
  updateSettings({ language });
  useLanguageDialog.setState({ open: false });
  void writePersisted(STORAGE_KEY, true).catch(() => undefined);
}

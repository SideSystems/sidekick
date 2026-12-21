import { z } from "zod";
import { create } from "zustand";
import { readPersisted, writePersisted } from "@/lib/persist";

/**
 * Points the viewer to the multistream button the first time the app starts with it, and stops: the next start, or opening the
 * multistream, ends it. Stored as `shown` (it was pointed out once) then `done`.
 */
const STORAGE_KEY = "multistream-hint";
const StageSchema = z.enum(["shown", "done"]);

export const useMultiHint = create<{ visible: boolean }>(() => ({ visible: false }));

let started = false;

export async function startMultiHint(): Promise<void> {
  if (started) return;
  started = true;
  const stage = await readPersisted(STORAGE_KEY, StageSchema).catch(() => "done" as const);
  if (stage === undefined) {
    await writePersisted(STORAGE_KEY, "shown");
    useMultiHint.setState({ visible: true });
  } else if (stage === "shown") {
    await writePersisted(STORAGE_KEY, "done");
  }
}

export function dismissMultiHint(): void {
  if (!useMultiHint.getState().visible) return;
  useMultiHint.setState({ visible: false });
  void writePersisted(STORAGE_KEY, "done");
}

import { create } from "zustand";
import { toKickError } from "@/kick/errors";
import { isCtrlvPicture } from "@/lib/imageLinks";
import { setPictureUrl, useSidePicker, type SavedPicture } from "./store";
import { copyCtrlvPicture, UploadLimitError } from "./upload";

/** When a host asks for a break without saying how long. kappalol.com says it: it takes 40 uploads a minute. */
const LIMIT_PAUSE_MS = 60_000;
/** A longer break than this is not worth waiting for, nor is asking for one picture more often than this. */
const MAX_PAUSE_MS = 15 * 60_000;
const MAX_LIMITS = 5;

export const onCtrlv = (pictures: readonly SavedPicture[]): SavedPicture[] => pictures.filter((p) => isCtrlvPicture(p.url));

interface CtrlvMove {
  running: boolean;
  /** Pictures tried so far. */
  done: number;
  total: number;
  /** During a break: when it goes on. */
  resumeAt: number | null;
  /** The last move left some pictures behind. */
  failed: boolean;
  /** How the move that just ended went, until its toast has gone. */
  result: { moved: number; left: number } | null;
}

/** Lives outside the panel: the move goes on while it is closed. */
export const useCtrlvMove = create<CtrlvMove>(() => ({ running: false, done: 0, total: 0, resumeAt: null, failed: false, result: null }));

async function pause(ms: number): Promise<void> {
  useCtrlvMove.setState({ resumeAt: Date.now() + ms });
  await new Promise((resolve) => setTimeout(resolve, ms));
  useCtrlvMove.setState({ resumeAt: null });
}

/** How long a host wants to be left alone, or `null` when the error is another one. */
function limitPause(error: unknown): number | null {
  if (error instanceof UploadLimitError) return error.retryAfterSecs === undefined ? LIMIT_PAUSE_MS : (error.retryAfterSecs + 1) * 1000;
  return toKickError(error).status === 429 ? LIMIT_PAUSE_MS : null;
}

const hasPicture = (id: string, url: string): boolean => useSidePicker.getState().pictures.some((p) => p.id === id && p.url === url);

/** Moves one picture, waiting out the breaks the hosts ask for. "stop": they want none for too long. */
async function movePicture(id: string, url: string): Promise<"moved" | "gone" | "failed" | "stop"> {
  for (let limits = 1; ; limits++) {
    // Removed meanwhile, or moved by the other window.
    if (!hasPicture(id, url)) return "gone";
    try {
      const copy = await copyCtrlvPicture(url);
      if (!hasPicture(id, url)) return "gone";
      setPictureUrl(id, url, copy);
      return "moved";
    } catch (error) {
      const wait = limitPause(error);
      if (wait === null) return "failed";
      if (wait > MAX_PAUSE_MS || limits === MAX_LIMITS) return "stop";
      await pause(wait);
    }
  }
}

/** Copies the saved ctrlv.cz pictures to kappalol.com one by one. A link changes only once its copy is up; the rest stay as they are. */
export async function moveCtrlvPictures(): Promise<void> {
  if (useCtrlvMove.getState().running) return;
  const todo = onCtrlv(useSidePicker.getState().pictures);
  if (todo.length === 0) return;
  useCtrlvMove.setState({ running: true, done: 0, total: todo.length, resumeAt: null, failed: false, result: null });
  let moved = 0;
  for (const [i, { id, url }] of todo.entries()) {
    const outcome = await movePicture(id, url);
    if (outcome === "stop") break;
    if (outcome === "moved") moved++;
    useCtrlvMove.setState({ done: i + 1 });
  }
  const left = todo.filter(({ id, url }) => hasPicture(id, url)).length;
  useCtrlvMove.setState({ running: false, failed: left > 0, result: { moved, left } });
}

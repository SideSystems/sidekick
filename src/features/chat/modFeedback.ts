import { create } from "zustand";

export interface ModFeedback {
  id: number;
  kind: "ok" | "error";
  text: string;
  /** Takes the action back (a timeout or ban → unban); the strip shows it as a button. */
  undo?: { label: string; run(): void };
}

/** The last moderation result (action done, or why Kick refused it); the chat shows it for a few seconds. */
export const useModFeedback = create<{ current: ModFeedback | null }>(() => ({ current: null }));

let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function showModFeedback(kind: ModFeedback["kind"], text: string, undo?: ModFeedback["undo"]): void {
  const id = ++seq;
  clearTimeout(timer);
  useModFeedback.setState({ current: { id, kind, text, undo } });
  timer = setTimeout(
    () => {
      if (useModFeedback.getState().current?.id === id) useModFeedback.setState({ current: null });
    },
    kind === "error" || undo ? 8_000 : 3_500,
  );
}

export function dismissModFeedback(): void {
  clearTimeout(timer);
  useModFeedback.setState({ current: null });
}

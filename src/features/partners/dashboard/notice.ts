import { create } from "zustand";

const SHOWN_MS = 4000;
let timer: ReturnType<typeof setTimeout> | undefined;

/** A short answer to what the user just did, in the dashboard's header. */
export const useNotice = create<{ text: string | null }>(() => ({ text: null }));

export function say(text: string): void {
  clearTimeout(timer);
  useNotice.setState({ text });
  timer = setTimeout(() => useNotice.setState({ text: null }), SHOWN_MS);
}

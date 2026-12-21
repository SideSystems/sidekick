import { create } from "zustand";

/**
 * Lets parts of chat outside the composer put text into it (the user card's
 * "Mention") or send through it (a copypasta chip), so sending keeps one path:
 * rules, cooldown, emote encoding and errors all live in the composer.
 */
interface ComposerRequest {
  text: string;
  mode: "insert" | "send";
  /** Insert only: set the text apart from the words around it with spaces. */
  spaced?: boolean;
  /** Distinguishes repeated identical requests. */
  seq: number;
}

export const useComposerBus = create<{ request: ComposerRequest | null }>(() => ({ request: null }));

let seq = 0;

export function insertIntoComposer(text: string): void {
  useComposerBus.setState({ request: { text, mode: "insert", seq: ++seq } });
}

/** Emote names (a stack's, in order) as separate words, e.g. when an emote in the chat is clicked. */
export function insertEmotesIntoComposer(names: readonly string[]): void {
  useComposerBus.setState({ request: { text: names.join(" "), mode: "insert", spaced: true, seq: ++seq } });
}

export function sendThroughComposer(text: string): void {
  useComposerBus.setState({ request: { text, mode: "send", seq: ++seq } });
}

export function clearComposerRequest(): void {
  useComposerBus.setState({ request: null });
}

export interface ReplyTarget {
  messageId: string;
  username: string;
  text: string;
}

/** The message the next sent message answers; null for a normal message. */
export const useReplyTarget = create<{ target: ReplyTarget | null }>(() => ({ target: null }));

export function startReply(target: ReplyTarget): void {
  useReplyTarget.setState({ target });
}

export function cancelReply(): void {
  useReplyTarget.setState({ target: null });
}

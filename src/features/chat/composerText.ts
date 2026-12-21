/** Pure text helpers for the chat composer: completion targets and insertion. */

export type CompletionKind = "emote" | "user" | "command" | "bot" | "value";

export interface CompletionTarget {
  kind: CompletionKind;
  /** What to match (without the ":" or "@" prefix). */
  query: string;
  /** Range of the typed word in the draft, replaced on accept. */
  start: number;
  end: number;
  /** A plain word (no ":"): only emotes starting with it are suggested. */
  bare?: boolean;
  /** A name in a command's argument: it is written as it is, without the "@". */
  plain?: boolean;
}

/** The word ending at the caret (no whitespace), and where it starts. */
function wordAt(text: string, caret: number): { word: string; start: number } {
  let start = caret;
  while (start > 0 && !/\s/.test(text[start - 1] ?? "")) start -= 1;
  return { word: text.slice(start, caret), start };
}

/**
 * What the caret is completing while typing: ":ka" → emotes containing "ka",
 * "@an" → chatters matching "an", a plain "ka" → emotes starting with "ka"
 * Null for shorter words.
 */
export function completionAt(text: string, caret: number): CompletionTarget | null {
  const { word, start } = wordAt(text, caret);
  if (word.startsWith(":") && word.length >= 3) return { kind: "emote", query: word.slice(1), start, end: caret };
  if (word.startsWith("@") && word.length >= 2) return { kind: "user", query: word.slice(1), start, end: caret };
  if (!word.startsWith(":") && !word.startsWith("@") && word.length >= 2)
    return { kind: "emote", query: word, start, end: caret, bare: true };
  return null;
}

/** Tab completion (7TV style): the bare word at the caret, as an emote query. */
export function tabCompletionAt(text: string, caret: number): CompletionTarget | null {
  const { word, start } = wordAt(text, caret);
  const query = word.replace(/^:/, "");
  return query.length >= 1 ? { kind: "emote", query, start, end: caret } : null;
}

/**
 * Replaces `start..end` with `insert`, padding with spaces so it stands as its
 * own word, and returns the new text and caret (after the trailing space).
 */
export function replaceRange(text: string, start: number, end: number, insert: string): { text: string; caret: number } {
  const before = text.slice(0, start);
  const after = text.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after.startsWith(" ") ? "" : " ";
  const next = `${before}${lead}${insert}${trail}${after}`;
  return { text: next, caret: before.length + lead.length + insert.length + 1 };
}

/** Users who spoke recently, most recent first, matching a prefix. */
export function matchChatters(usernames: readonly string[], query: string, limit: number): string[] {
  const q = query.toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];
  for (let i = usernames.length - 1; i >= 0 && result.length < limit; i--) {
    const name = usernames[i];
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    if (name.toLowerCase().startsWith(q)) result.push(name);
  }
  return result;
}

import { matchCommands, type ChannelCommand } from "@/kick/thirdParty/botCommands";

/** What typing "!" at the start of a message completes: the bots' commands whose name (or alias) starts with what follows. */
export interface BotCompletion {
  /** What is typed after the "!". */
  query: string;
  /** Where the "!" is in the text. */
  start: number;
  matches: ChannelCommand[];
}

/**
 * The commands to suggest at the end of `before` (the text up to the caret): while the first word of the message is "!" and some
 * letters. Null when it is not that, when nothing fits, or when the name is typed out in full (Enter then sends it, as with "/").
 */
export function botCompletionFor(before: string, commands: readonly ChannelCommand[], limit: number): BotCompletion | null {
  const typed = /^\s*!([^\s!]*)$/.exec(before);
  if (!typed || commands.length === 0) return null;
  const query = (typed[1] ?? "").toLowerCase();
  const matches = matchCommands(commands, query, limit);
  if (matches.length === 0) return null;
  const [only] = matches;
  if (matches.length === 1 && only?.name === query) return null;
  return { query, start: before.indexOf("!"), matches };
}

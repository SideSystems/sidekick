import { searchEmotes, type Emote } from "@/kick/emotes";
import type { ChannelCommand } from "@/kick/thirdParty/botCommands";
import { botCompletionFor } from "../botCompletion";
import { matchChatters, type CompletionTarget } from "../composerText";
import { commandCompletionFor } from "../modCommands";
import { emptyCompletion, type Completion } from "./completion";

/** Suggestions shown at once while completing; arrows move, Tab/Enter accept. */
const SUGGESTION_LIMIT = 8;
/** Emotes and chatters scroll in the list, so many more are offered. */
const SCROLL_SUGGESTION_LIMIT = 100;

/** What there is to offer in this chat. */
export interface CompletionSources {
  /** The emotes the viewer can use here. */
  emotes: readonly Emote[];
  /** Usernames of recent messages, oldest first. */
  chatters: () => string[];
  /** Whether the moderators' commands are offered too. */
  canModerate: boolean;
  bots: readonly ChannelCommand[];
}

/** The emotes or chatters that fit `target`; null when there is nothing to offer. */
export function suggest(target: CompletionTarget | null, sources: CompletionSources): Completion | null {
  if (!target) return null;
  const emotes = target.kind === "emote" ? searchEmotes(sources.emotes, target.query, SCROLL_SUGGESTION_LIMIT, target.bare) : [];
  // A plain word that already is the only match needs no list.
  if (target.bare && emotes.length === 1 && emotes[0]?.name === target.query) return null;
  const users = target.kind === "user" ? matchChatters(sources.chatters(), target.query, SCROLL_SUGGESTION_LIMIT) : [];
  // A name typed out in full in a command needs no list: Enter then sends the command.
  if (target.plain && users.length === 1 && users[0]?.toLowerCase() === target.query.toLowerCase()) return null;
  return emotes.length || users.length ? { ...emptyCompletion(target), emotes, users } : null;
}

/**
 * The list for a command being typed: the commands that fit its name, a chatter for its name argument, or the usual values
 * for another argument. Undefined when the text is no command (emotes then complete as usual); null when there is nothing to offer.
 * `tabbed` is how far Tab has moved on through the optional arguments.
 */
export function commandCompletionAt(
  text: string,
  caret: number,
  tabbed: number,
  sources: CompletionSources,
): Completion | null | undefined {
  const found = commandCompletionFor(text.slice(0, caret), sources.canModerate, tabbed);
  if (!found) return found;
  if (found.kind === "user") {
    return suggest({ kind: "user", query: found.query, start: found.start, end: caret, plain: true }, sources);
  }
  const target: CompletionTarget = { kind: found.kind, query: found.query, start: found.start, end: caret };
  return found.kind === "command"
    ? { ...emptyCompletion(target), commands: [...found.commands] }
    : { ...emptyCompletion(target), values: [...found.values] };
}

/** The bots' commands that fit "!" and some letters at the start of the message. */
export function botCompletionAt(text: string, caret: number, sources: CompletionSources): Completion | null {
  const found = botCompletionFor(text.slice(0, caret), sources.bots, SUGGESTION_LIMIT);
  if (!found) return null;
  const target: CompletionTarget = { kind: "bot", query: found.query, start: found.start, end: caret };
  return { ...emptyCompletion(target), bots: found.matches };
}

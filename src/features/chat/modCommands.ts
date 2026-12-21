import { MAX_TIMEOUT_MINUTES } from "@/kick/official/moderation";
import { CLIP_MIN_S, CLIP_SOURCE_MAX_S, CLIP_TITLE_MAX } from "@/kick/unofficial/clipCreate";
import { t } from "@/i18n";

/** The chat modes a command turns on or off. */
export type ChatModeName = "emoteonly" | "followonly" | "slow" | "subonly";

export type ModCommand =
  | { kind: "timeout"; username: string; minutes: number | null; reason: string | null }
  | { kind: "ban"; username: string; reason: string | null }
  | { kind: "unban"; username: string }
  | { kind: "delete"; username: string }
  | { kind: "clear" }
  | { kind: "poll" }
  | { kind: "prediction" }
  | { kind: "polldelete" }
  | { kind: "category"; name: string }
  /** `value`: minutes for followers-only, seconds for slow mode; null when not given. */
  | { kind: "mode"; mode: ChatModeName; on: boolean; value: number | null }
  | { kind: "title"; title: string }
  | { kind: "clip"; duration: number | null; title: string | null }
  | { kind: "user"; username: string };

/** Typed something that starts like a command but can't be run; `message` says how to use it. */
export interface ModCommandUsage {
  kind: "usage";
  message: string;
}

export const REASON_MAX = 100;
/** Kick's own limit for a stream title. */
export const STREAM_TITLE_MAX = 100;
/** Kick's slow mode takes 1 to 120 seconds. */
export const SLOW_MODE_MAX_SECONDS = 120;
/** The length of a clip made with `/clip` when none is given, in seconds (the editor starts with it too). */
export const DEFAULT_CLIP_SECONDS = 30;

/** Who may use a command: anyone signed in, or a moderator (the broadcaster included). */
export type CommandRole = "viewer" | "moderator";

/** What the suggestion strip shows while a command is typed. */
export const MOD_COMMAND_HELP: ReadonlyArray<{ name: string; usage: string; about: string; role: CommandRole }> = [
  {
    name: "clip",
    usage: "/clip [seconds] [title]",
    get about() {
      return t("Clip the last moments of the stream (30 s by default)");
    },
    role: "viewer",
  },
  {
    name: "timeout",
    usage: "/timeout user [10m] [reason]",
    get about() {
      return t("Time a user out (minutes, or 30s 1h 2d 1w)");
    },
    role: "moderator",
  },
  {
    name: "ban",
    usage: "/ban user [reason]",
    get about() {
      return t("Ban a user");
    },
    role: "moderator",
  },
  {
    name: "unban",
    usage: "/unban user",
    get about() {
      return t("Lift a ban or a timeout");
    },
    role: "moderator",
  },
  {
    name: "untimeout",
    usage: "/untimeout user",
    get about() {
      return t("Same as /unban");
    },
    role: "moderator",
  },
  {
    name: "delete",
    usage: "/delete user",
    get about() {
      return t("Delete a user's latest message");
    },
    role: "moderator",
  },
  {
    name: "clear",
    usage: "/clear",
    get about() {
      return t("Clear the chat");
    },
    role: "moderator",
  },
  {
    name: "slow",
    usage: "/slow on|off [seconds]",
    get about() {
      return t("Slow mode: seconds between messages (1 to 120)");
    },
    role: "moderator",
  },
  {
    name: "followonly",
    usage: "/followonly on|off [minutes]",
    get about() {
      return t("Only followers can chat, after following for a while");
    },
    role: "moderator",
  },
  {
    name: "subonly",
    usage: "/subonly on|off",
    get about() {
      return t("Only subscribers can chat");
    },
    role: "moderator",
  },
  {
    name: "emoteonly",
    usage: "/emoteonly on|off",
    get about() {
      return t("Only emotes can be sent");
    },
    role: "moderator",
  },
  {
    name: "title",
    usage: "/title text",
    get about() {
      return t("Change the stream's title");
    },
    role: "moderator",
  },
  {
    name: "user",
    usage: "/user name",
    get about() {
      return t("Open a user's card");
    },
    role: "moderator",
  },
  {
    name: "poll",
    usage: "/poll",
    get about() {
      return t("Start a poll");
    },
    role: "moderator",
  },
  {
    name: "polldelete",
    usage: "/polldelete",
    get about() {
      return t("End the running poll");
    },
    role: "moderator",
  },
  {
    name: "prediction",
    usage: "/prediction",
    get about() {
      return t("Start a prediction");
    },
    role: "moderator",
  },
  {
    name: "category",
    usage: "/category name",
    get about() {
      return t("Change the stream's category (suggestions as you type)");
    },
    role: "moderator",
  },
];

/** The longest category name `/category` takes. */
export const CATEGORY_NAME_MAX = 100;

const UNIT_MINUTES: Record<string, number> = { s: 1 / 60, m: 1, h: 60, d: 1440, w: 10_080 };

/** "10", "10m", "1h", "2d", "1w" → whole minutes (at least 1, at most Kick's week); null when not a duration. */
export function parseDuration(word: string): number | null {
  const match = /^(\d{1,6})([smhdw]?)$/i.exec(word);
  if (!match) return null;
  const minutes = Number(match[1]) * UNIT_MINUTES[(match[2] ?? "").toLowerCase() || "m"]!;
  return Math.min(MAX_TIMEOUT_MINUTES, Math.max(1, Math.ceil(minutes)));
}

const cleanName = (word: string) => word.replace(/^@/, "");
const USERNAME = /^[A-Za-z0-9_-]{1,40}$/;

const onOff = (word: string | undefined): boolean | null => {
  const value = word?.toLowerCase();
  return value === "on" ? true : value === "off" ? false : null;
};

/**
 * Reads a command typed in the composer. Anything that isn't one of ours (a plain message, `/shrug`, a command Kick
 * has but we don't, a moderator's command typed by someone who is not one) is `null` and is sent as typed.
 */
export function parseModCommand(text: string, { moderator = true }: { moderator?: boolean } = {}): ModCommand | ModCommandUsage | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;
  const [head = "", ...rest] = trimmed.split(/\s+/);
  const name = head.slice(1).toLowerCase();
  const help = MOD_COMMAND_HELP.find((h) => h.name === name);
  if (!help || (help.role === "moderator" && !moderator)) return null;
  const usage = (): ModCommandUsage => ({ kind: "usage", message: `Usage: ${help.usage}` });

  if (name === "clear") return rest.length === 0 ? { kind: "clear" } : usage();
  if (name === "poll" || name === "prediction" || name === "polldelete") return rest.length === 0 ? { kind: name } : usage();
  if (name === "category") {
    const category = rest.join(" ").trim();
    return category && category.length <= CATEGORY_NAME_MAX ? { kind: "category", name: category } : usage();
  }
  if (name === "title") {
    const title = rest.join(" ").trim();
    return title && title.length <= STREAM_TITLE_MAX ? { kind: "title", title } : usage();
  }
  if (name === "emoteonly" || name === "subonly") {
    const on = onOff(rest[0]);
    return on !== null && rest.length === 1 ? { kind: "mode", mode: name, on, value: null } : usage();
  }
  if (name === "slow") {
    const on = onOff(rest[0]);
    if (on === null || rest.length > 2) return usage();
    if (rest[1] === undefined) return { kind: "mode", mode: "slow", on, value: null };
    const seconds = /^\d{1,3}$/.test(rest[1]) ? Number(rest[1]) : 0;
    return seconds >= 1 && seconds <= SLOW_MODE_MAX_SECONDS ? { kind: "mode", mode: "slow", on, value: seconds } : usage();
  }
  if (name === "followonly") {
    const on = onOff(rest[0]);
    if (on === null || rest.length > 2) return usage();
    if (rest[1] === undefined) return { kind: "mode", mode: "followonly", on, value: null };
    const minutes = parseDuration(rest[1]);
    return minutes !== null ? { kind: "mode", mode: "followonly", on, value: minutes } : usage();
  }
  if (name === "clip") {
    // A first word that is a number is the length; everything else is the title.
    const first = rest[0] ?? "";
    const hasLength = /^\d{1,4}$/.test(first);
    const duration = hasLength ? Number(first) : null;
    if (duration !== null && (duration < CLIP_MIN_S || duration > CLIP_SOURCE_MAX_S)) {
      return {
        kind: "usage",
        message: t("A clip is {CLIP_MIN_S} to {CLIP_SOURCE_MAX_S} seconds long.", {
          CLIP_MIN_S: CLIP_MIN_S,
          CLIP_SOURCE_MAX_S: CLIP_SOURCE_MAX_S,
        }),
      };
    }
    const title = (hasLength ? rest.slice(1) : rest).join(" ").trim() || null;
    if (title !== null && title.length > CLIP_TITLE_MAX)
      return { kind: "usage", message: t("The title can be at most {CLIP_TITLE_MAX} characters.", { CLIP_TITLE_MAX: CLIP_TITLE_MAX }) };
    return { kind: "clip", duration, title };
  }

  const username = cleanName(rest[0] ?? "");
  if (!USERNAME.test(username)) return usage();
  const after = rest.slice(1);

  if (name === "user") return after.length === 0 ? { kind: "user", username } : usage();
  if (name === "unban" || name === "untimeout") return after.length === 0 ? { kind: "unban", username } : usage();
  if (name === "delete") return after.length === 0 ? { kind: "delete", username } : usage();

  let minutes: number | null = null;
  let reasonWords = after;
  if (name === "timeout" && after.length > 0) {
    const duration = parseDuration(after[0]!);
    if (duration !== null) {
      minutes = duration;
      reasonWords = after.slice(1);
    }
  }
  const reason = reasonWords.join(" ").trim() || null;
  if (reason !== null && reason.length > REASON_MAX)
    return { kind: "usage", message: t("The reason can be at most {REASON_MAX} characters.", { REASON_MAX: REASON_MAX }) };
  return name === "ban" ? { kind: "ban", username, reason } : { kind: "timeout", username, minutes, reason };
}

/** The part after `/category ` that is being typed, or null when the text is not that command. */
export function categoryQuery(text: string): string | null {
  const match = /^\/category\s+(.+)$/i.exec(text.trimStart());
  const query = match?.[1]?.trim();
  return query ? query.slice(0, CATEGORY_NAME_MAX) : null;
}

/** Commands whose name starts with what is typed after the slash, for the suggestion strip; a viewer sees only theirs. */
export function suggestModCommands(text: string, moderator = true): typeof MOD_COMMAND_HELP {
  const match = /^\/([a-z]*)$/i.exec(text.trimStart());
  if (!match) return [];
  const typed = (match[1] ?? "").toLowerCase();
  return MOD_COMMAND_HELP.filter((h) => h.name.startsWith(typed) && (moderator || h.role === "viewer"));
}

/**
 * Which argument of a command the word at `at` is (counting from 0). Words past the last argument belong to it: a reason or a
 * title is free text. An optional argument that was left out is skipped: the second word of /timeout is the reason when it is not a
 * length, and the first word of /clip is the title when it is not a number.
 */
function argumentAt(name: string, words: readonly string[], at: number, params: number): number {
  let index = Math.min(at, params - 1);
  if (name === "timeout" && at >= 1) {
    const second = words[1];
    index = second !== undefined && parseDuration(second) === null ? 2 : Math.min(at, 2);
  }
  if (name === "clip") {
    const first = words[0];
    index = first !== undefined && !/^\d+$/.test(first) ? 1 : Math.min(at, 1);
  }
  return index;
}

/** Commands whose last argument is free text (a reason, a title): it takes however many words follow. */
const FREE_TEXT_LAST = new Set(["timeout", "ban", "title", "category", "clip"]);

/** Whether the word at `at` comes after every argument of a command that has a fixed number of them: nothing is left to type. */
function pastLastArgument(name: string, at: number, params: number): boolean {
  return params > 0 && !FREE_TEXT_LAST.has(name) && at >= params;
}

/** A command's usage line, split into its words, with the word being typed marked. */
export interface CommandUsageView {
  name: string;
  about: string;
  parts: Array<{ text: string; active: boolean }>;
  /** The argument being typed, with what goes there; null for a command without any. */
  param: CommandParam | null;
}

/**
 * Once the name of a command is typed and a space follows, what to show instead of the list: the command's usage with the
 * argument that is being typed marked. A free-text last argument (a reason, a title) stays marked however many words it takes.
 * Null for text that is not a command the viewer may use.
 */
export function commandUsageAt(text: string, moderator = true, tabbed = 0): CommandUsageView | null {
  const trimmed = text.trimStart();
  const named = /^\/([a-z]+)\s/i.exec(trimmed);
  if (!named) return null;
  const name = (named[1] ?? "").toLowerCase();
  const help = MOD_COMMAND_HELP.find((h) => h.name === name);
  if (!help || (help.role === "moderator" && !moderator)) return null;

  const words = trimmed.slice(named[0].length).trim().split(/\s+/).filter(Boolean);
  const typingNext = /\s$/.test(trimmed) || words.length === 0;
  const usageWords = help.usage.split(" ");
  const params = usageWords.length - 1;
  const current = (words.length === 0 ? 0 : typingNext ? words.length : words.length - 1) + (typingNext && tabbed > 1 ? tabbed - 1 : 0);
  if (pastLastArgument(name, current, params)) return null;
  const active = params === 0 ? null : argumentAt(name, words, current, params);

  return {
    name,
    about: help.about,
    parts: usageWords.map((word, i) => ({ text: word, active: active !== null && i === active + 1 })),
    param: active === null ? null : (commandParams(name)[active] ?? null),
  };
}

/** A stretch of the typed text that is part of a command: its name, or one of its arguments. */
export interface CommandMark {
  start: number;
  end: number;
  kind: "name" | "arg";
  /** The argument whose last word is being typed. */
  active?: boolean;
  /** The name of the argument (`user`, `length`…), shown in its pill as a label; not part of the text. */
  label?: string;
}

/**
 * The parts of a typed command to colour in the message box: the name, and each argument (a free-text one, a reason or
 * a title, as one piece, however many words it takes). Empty for text that is not a command the viewer may use.
 */
export function commandMarks(text: string, moderator = true): CommandMark[] {
  const lead = text.length - text.trimStart().length;
  const named = /^\/([a-z]+)(?=\s|$)/i.exec(text.slice(lead));
  if (!named) return [];
  const name = (named[1] ?? "").toLowerCase();
  const help = MOD_COMMAND_HELP.find((h) => h.name === name);
  if (!help || (help.role === "moderator" && !moderator)) return [];

  const nameEnd = lead + named[0].length;
  const marks: CommandMark[] = [{ start: lead, end: nameEnd, kind: "name" }];
  const params = help.usage.split(" ").length - 1;
  if (params === 0) return marks;

  const found = [...text.slice(nameEnd).matchAll(/\S+/g)].map((m) => ({ word: m[0], start: nameEnd + (m.index ?? 0) }));
  const words = found.map((f) => f.word);
  let previous = -1;
  found.forEach((f, i) => {
    const index = argumentAt(name, words, i, params);
    const end = f.start + f.word.length;
    const last = marks[marks.length - 1];
    if (index === previous && last?.kind === "arg") last.end = end;
    else
      marks.push({ start: f.start, end, kind: "arg", ...(commandParams(name)[index] ? { label: commandParams(name)[index]?.name } : {}) });
    previous = index;
  });
  // The word at the end of the text is the one being typed, unless a space already ended it.
  const tail = marks[marks.length - 1];
  if (tail?.kind === "arg" && !/\s$/.test(text)) tail.active = true;
  // A space inside free text (a title, a reason) stays in its pill: the next word is still part of it.
  else if (tail?.kind === "arg" && commandArgumentAt(text, moderator)?.continues) {
    tail.end = text.length;
    tail.active = true;
  }
  return marks;
}

/** What an argument of a command is, so the box can offer people for a name and a few usual values for the rest. */
export type ArgumentKind = "user" | "on-off" | "timeout-length" | "follow-length" | "slow-seconds" | "clip-seconds";

const ARGUMENT_KINDS: Readonly<Record<string, readonly ArgumentKind[]>> = {
  timeout: ["user", "timeout-length"],
  ban: ["user"],
  unban: ["user"],
  untimeout: ["user"],
  delete: ["user"],
  user: ["user"],
  slow: ["on-off", "slow-seconds"],
  followonly: ["on-off", "follow-length"],
  subonly: ["on-off"],
  emoteonly: ["on-off"],
  clip: ["clip-seconds"],
};

/** The values a moderator reaches for most, offered as buttons for an argument that takes a number or a switch. */
export const ARGUMENT_PRESETS: Readonly<Record<Exclude<ArgumentKind, "user">, readonly string[]>> = {
  "on-off": ["on", "off"],
  "timeout-length": ["1m", "5m", "10m", "30m", "1h", "1d", "1w"],
  "follow-length": ["10m", "30m", "1h", "1d", "1w"],
  "slow-seconds": ["3", "5", "10", "30", "60"],
  "clip-seconds": ["15", "30", "60", "90"],
};

/** The argument of a command at the end of `text`, the word being typed (or the empty place for the next one). */
export interface CommandArgument {
  name: string;
  /** Which argument, counting from 0. */
  index: number;
  kind: ArgumentKind | null;
  /** The word being typed: where it is in the text, and what it says so far. */
  word: { start: number; end: number; text: string };
  /** A space follows words of this same argument (free text such as a reason): the next word joins it, no new argument starts. */
  continues: boolean;
}

/**
 * Where the end of `text` stands in a command: which argument is being typed and what kind it is. `tabbed` is how far Tab
 * has moved on through the optional arguments after the last space (see `tabStep`). Null for text that is not a
 * command the viewer may use, or while the name itself is still being typed.
 */
export function commandArgumentAt(text: string, moderator = true, tabbed = 0): CommandArgument | null {
  const lead = text.length - text.trimStart().length;
  const named = /^\/([a-z]+)\s/i.exec(text.slice(lead));
  if (!named) return null;
  const name = (named[1] ?? "").toLowerCase();
  const help = MOD_COMMAND_HELP.find((h) => h.name === name);
  if (!help || (help.role === "moderator" && !moderator)) return null;
  const params = help.usage.split(" ").length - 1;
  if (params === 0) return null;

  const argsFrom = lead + named[0].length;
  const words = [...text.slice(argsFrom).matchAll(/\S+/g)].map((m) => ({ text: m[0], start: argsFrom + (m.index ?? 0) }));
  const typingNext = /\s$/.test(text) || words.length === 0;
  // Tab opens the next optional argument (1) and then skips on to the one after it (2, 3…).
  const skipped = typingNext && tabbed > 1 ? tabbed - 1 : 0;
  const at = (words.length === 0 ? 0 : typingNext ? words.length : words.length - 1) + skipped;
  const past = pastLastArgument(name, at, params);
  const index = past
    ? params
    : argumentAt(
        name,
        words.map((w) => w.text),
        at,
        params,
      );
  const current = typingNext ? undefined : words[words.length - 1];
  const continues =
    typingNext &&
    words.length > 0 &&
    skipped === 0 &&
    !past &&
    index ===
      argumentAt(
        name,
        words.map((w) => w.text),
        words.length - 1,
        params,
      );
  return {
    name,
    index,
    continues,
    kind: past ? null : (ARGUMENT_KINDS[name]?.[index] ?? null),
    word: { start: current?.start ?? text.length, end: text.length, text: current?.text ?? "" },
  };
}

/** The usual values for the argument being typed that still fit what was typed of it. */
export function argumentPresets(argument: CommandArgument | null): readonly string[] {
  if (!argument || !argument.kind || argument.kind === "user") return [];
  const typed = argument.word.text.toLowerCase();
  return ARGUMENT_PRESETS[argument.kind].filter((preset) => preset.startsWith(typed));
}

/** What the end of the typed text can complete, while it is a command (see `commandCompletionFor`). */
export type CommandCompletion =
  | { kind: "command"; query: string; start: number; commands: typeof MOD_COMMAND_HELP }
  | { kind: "user"; query: string; start: number }
  | { kind: "value"; query: string; start: number; values: readonly string[] };

/**
 * What to offer at the end of `before` (the text up to the caret) when it is a command: the commands that fit the name being
 * typed, a chatter for the name argument, or the usual values for another. `undefined` when it is not a command at all (the
 * box then completes emotes as usual); `null` when it is one but there is nothing to offer.
 */
export function commandCompletionFor(before: string, moderator = true, tabbed = 0): CommandCompletion | null | undefined {
  const typedName = /^\s*\/([a-z]*)$/i.exec(before);
  if (typedName) {
    const query = (typedName[1] ?? "").toLowerCase();
    const commands = suggestModCommands(before, moderator);
    if (commands.length === 0) return undefined;
    // A command that takes nothing, typed out in full, needs no list: Enter then sends it.
    const [only] = commands;
    if (commands.length === 1 && only?.name === query && only.usage.split(" ").length === 1) return null;
    return { kind: "command", query, start: before.indexOf("/"), commands };
  }
  const argument = commandArgumentAt(before, moderator, tabbed);
  if (!argument) return undefined;
  if (argument.kind === "user") return { kind: "user", query: argument.word.text.replace(/^@/, ""), start: argument.word.start };
  const values = argumentPresets(argument);
  return values.length > 0 ? { kind: "value", query: argument.word.text, start: argument.word.start, values } : null;
}

/** An argument of a command, as the pills in the message box and the line above it name it. */
export interface CommandParam {
  name: string;
  optional: boolean;
  /** What to put there, in a few words. */
  about: string;
}

// `about` is read when it is shown, so it comes out in the language of that moment.
const required = (name: string, about: string): CommandParam => ({
  name,
  optional: false,
  get about() {
    return t(about);
  },
});
const optional = (name: string, about: string): CommandParam => ({
  name,
  optional: true,
  get about() {
    return t(about);
  },
});
const USER: CommandParam = required("user", "Who: start typing a name, or pick someone from the chat");
const ON_OFF: CommandParam = required("on|off", "Turn it on or off");

/** The arguments of each command, in order. Same count as the words after the name in its usage line. */
const COMMAND_PARAMS: Readonly<Record<string, readonly CommandParam[]>> = {
  clip: [optional("seconds", "How much to clip: 10 to 180 seconds, 30 if left out"), optional("title", "What to call the clip")],
  timeout: [
    USER,
    optional("length", "How long: 10m, 1h, 2d, 1w. Your quick timeout if left out"),
    optional("reason", "Why; the person is told"),
  ],
  ban: [USER, optional("reason", "Why; the person is told")],
  unban: [USER],
  untimeout: [USER],
  delete: [
    {
      ...USER,
      get about() {
        return t("Whose latest message to delete");
      },
    },
  ],
  slow: [ON_OFF, optional("seconds", "Seconds between messages, 1 to 120")],
  followonly: [ON_OFF, optional("minutes", "How long they must have followed: 10m, 1h, 1d")],
  subonly: [ON_OFF],
  emoteonly: [ON_OFF],
  title: [required("text", "The stream's new title")],
  user: [
    {
      ...USER,
      get about() {
        return t("Whose card to open");
      },
    },
  ],
  category: [required("name", "The category to move the stream to")],
};

/** The arguments of a command by its name; none for one that takes nothing. */
export function commandParams(name: string): readonly CommandParam[] {
  return COMMAND_PARAMS[name] ?? [];
}

/** What follows what is typed of a command: the arguments still to come, as the empty pills in the message box. */
export interface CommandGhosts {
  /** The pills to show: the required arguments still to come, and the field being started. */
  pills: Array<{ label: string; active: boolean }>;
  /** How many optional arguments wait behind "+2 more" until Tab opens them. */
  more: number;
}

/**
 * The arguments still to come after what is typed, once the name is followed by a space. A required argument that is next is a
 * field at once; an optional one waits behind "+N more" until Tab opens it (`tabbed`). The field is the active pill while a
 * word is not being typed. Null when nothing is left, or the text is not a command the viewer may use.
 */
export function commandGhosts(text: string, moderator = true, tabbed = 0): CommandGhosts | null {
  const argument = commandArgumentAt(text, moderator, tabbed);
  if (!argument || argument.continues) return null;
  const params = commandParams(argument.name);
  const starting = argument.word.text === "";
  const rest = params.slice(starting ? argument.index : argument.index + 1);
  if (rest.length === 0) return null;
  const slot = starting && (!rest[0]?.optional || tabbed > 0) ? 0 : -1;
  const pills: CommandGhosts["pills"] = [];
  let more = 0;
  rest.forEach((param, i) => {
    if (i === slot) pills.push({ label: param.name, active: true });
    else if (!param.optional) pills.push({ label: param.name, active: false });
    else more += 1;
  });
  return pills.length > 0 || more > 0 ? { pills, more } : null;
}

/** What Tab does at the end of a command: finish the word with a space, open an optional argument, skip it, or stop. */
export type TabStep =
  { kind: "space"; tabbed: number } | { kind: "reveal"; tabbed: number } | { kind: "skip"; tabbed: number } | { kind: "stop" };

/**
 * Tab moves on to the next argument. After a word it ends it with a space and starts the next argument (opening it when it is
 * optional); in an empty optional argument it opens it, and then skips it for the one after; and where there is nothing to move
 * on to, a required argument that cannot be skipped or the last one, it stops (the box knocks). Null when it is not a command.
 */
export function tabStep(text: string, moderator = true, tabbed = 0): TabStep | null {
  const argument = commandArgumentAt(text, moderator, tabbed);
  if (!argument) return null;
  if (argument.continues) return { kind: "stop" };
  const params = commandParams(argument.name);
  if (argument.word.text !== "") {
    const next = params[argument.index + 1];
    return next ? { kind: "space", tabbed: next.optional ? 1 : 0 } : { kind: "stop" };
  }
  const current = params[argument.index];
  if (!current?.optional) return { kind: "stop" };
  if (tabbed === 0) return { kind: "reveal", tabbed: 1 };
  return params[argument.index + 1] ? { kind: "skip", tabbed: tabbed + 1 } : { kind: "stop" };
}

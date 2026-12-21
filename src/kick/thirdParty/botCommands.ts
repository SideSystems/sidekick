/**
 * What a streamer's chat bots offer, as one list: StreamElements, Botrix and botti2K publish their commands on the web. Each service has its own file that turns its answer into `ChannelCommand`s; this one holds the shape,
 * the merge, and the way a reply is shown (its variables made readable, its length cut).
 */
export type CommandSource = "streamelements" | "botrix" | "botti2k";

export const SOURCE_NAMES: Readonly<Record<CommandSource, string>> = {
  streamelements: "StreamElements",
  botrix: "Botrix",
  botti2k: "botti2K",
};
export const SOURCE_SHORT: Readonly<Record<CommandSource, string>> = { streamelements: "SE", botrix: "Botrix", botti2k: "botti2K" };

export interface ChannelCommand {
  /** What is typed after the "!": "dc" for !dc. */
  name: string;
  aliases: string[];
  /** What the bot answers, as the bot has it (variables not yet made readable). */
  reply: string;
  /** Every bot that has the command (the same name in two bots is one entry). */
  sources: CommandSource[];
  /** Only moderators (and the broadcaster) can use it. */
  modOnly: boolean;
  /** StreamElements loyalty points it costs; null when free. */
  cost: number | null;
  /** The longest of the user and global cooldowns, in seconds; null when there is none. */
  cooldownS: number | null;
}

/** The longest reply shown in a row; the whole of it shows on hover. */
export const REPLY_LIMIT = 62;

/** A name as the bots write it: no "!", no spaces, lowercase for matching. */
export function cleanName(raw: string): string {
  return raw.trim().replace(/^!+/, "").toLowerCase();
}

/** What each bot's variable stands for, in a word. The first word of a variable decides; the rest are its arguments. */
const VARIABLES: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(user|sender|user\.name)$/, "user"],
  [/^(touser|1|target|\d+)$/, "target"],
  [/^(user\.points|points)$/, "points"],
  [/^(user\.rank|rank)$/, "rank"],
  [/^(channel\.uptime|uptime)$/, "uptime"],
  [/^random\./, "random"],
  [/^count$/, "count"],
];

function readable(variable: string): string {
  const head = variable.trim().split(/\s/)[0] ?? "";
  const known = VARIABLES.find(([pattern]) => pattern.test(head));
  return `⟨${known ? known[1] : head || "…"}⟩`;
}

/**
 * The reply with its variables ($(user), ${touser}, $(random.pick 'a' 'b')…) written as ⟨user⟩, ⟨target⟩, ⟨random⟩. A variable
 * can hold brackets of its own, so the end is found by counting; an unclosed one stays as it is.
 */
export function describeReply(reply: string): string {
  let out = "";
  let i = 0;
  while (i < reply.length) {
    const open = reply[i] === "$" && (reply[i + 1] === "(" || reply[i + 1] === "{") ? reply[i + 1] : null;
    if (open) {
      const close = open === "(" ? ")" : "}";
      let depth = 0;
      let end = -1;
      for (let j = i + 1; j < reply.length; j++) {
        if (reply[j] === open) depth += 1;
        else if (reply[j] === close && --depth === 0) {
          end = j;
          break;
        }
      }
      if (end > 0) {
        out += readable(reply.slice(i + 2, end));
        i = end + 1;
        continue;
      }
    }
    out += reply[i];
    i += 1;
  }
  return out.replace(/\s+/g, " ").trim();
}

/** `text` cut to `max` characters with an ellipsis; `cut` tells whether anything was left out. */
export function truncate(text: string, max = REPLY_LIMIT): { text: string; cut: boolean } {
  const chars = Array.from(text);
  return chars.length <= max ? { text, cut: false } : { text: `${chars.slice(0, max).join("").trimEnd()}…`, cut: true };
}

/** The lists of all sources as one, by name. A name (or alias) that two bots both have becomes one entry with both sources. */
export function mergeCommands(...lists: ReadonlyArray<readonly ChannelCommand[]>): ChannelCommand[] {
  const byName = new Map<string, ChannelCommand>();
  for (const command of lists.flat()) {
    if (!command.name) continue;
    const have = byName.get(command.name);
    if (!have) {
      byName.set(command.name, { ...command, sources: [...command.sources], aliases: [...command.aliases] });
      continue;
    }
    have.sources = [...new Set([...have.sources, ...command.sources])];
    have.aliases = [...new Set([...have.aliases, ...command.aliases])].filter((a) => a !== have.name);
    have.modOnly = have.modOnly && command.modOnly;
    have.cost ??= command.cost;
    have.cooldownS ??= command.cooldownS;
    if (!have.reply) have.reply = command.reply;
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The commands this viewer can use: a moderator's are left out for everyone else. */
export function usableCommands(commands: readonly ChannelCommand[], moderator: boolean): ChannelCommand[] {
  return moderator ? [...commands] : commands.filter((c) => !c.modOnly);
}

/** Commands whose name or alias starts with `query` (no "!"), names before aliases, shortest names first. */
export function matchCommands(commands: readonly ChannelCommand[], query: string, limit: number): ChannelCommand[] {
  const q = cleanName(query);
  const byName = commands.filter((c) => c.name.startsWith(q));
  const byAlias = commands.filter((c) => !c.name.startsWith(q) && c.aliases.some((a) => a.startsWith(q)));
  return [...byName.sort((a, b) => a.name.length - b.name.length || a.name.localeCompare(b.name)), ...byAlias].slice(0, limit);
}

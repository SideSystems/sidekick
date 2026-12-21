/** Twitch chat speaks IRCv3 over a WebSocket: one message per line, tags first. */

export interface IrcMessage {
  tags: Record<string, string>;
  prefix: string | null;
  command: string;
  params: string[];
}

export interface TwitchChatMessage {
  id: string;
  login: string;
  displayName: string;
  color: string | null;
  /** `name/version`, as in Twitch's `badges` tag. */
  badges: string[];
  text: string;
  /** Twitch's own emotes in the text, by the word they replace. */
  emotes: Array<{ id: string; name: string }>;
  action: boolean;
  sentAt: number;
  /** A notice from Twitch (slow mode, a ban…), not a user's message. */
  system?: boolean;
}

const TAG_ESCAPES: Record<string, string> = { s: " ", ":": ";", "\\": "\\", r: "\r", n: "\n" };

function unescapeTag(value: string): string {
  return value.replace(/\\(.)/g, (_, c: string) => TAG_ESCAPES[c] ?? c);
}

export function parseIrc(line: string): IrcMessage | null {
  let rest = line.trimEnd();
  if (!rest) return null;
  const tags: Record<string, string> = {};
  if (rest.startsWith("@")) {
    const end = rest.indexOf(" ");
    for (const pair of rest.slice(1, end).split(";")) {
      const eq = pair.indexOf("=");
      if (eq === -1) tags[pair] = "";
      else tags[pair.slice(0, eq)] = unescapeTag(pair.slice(eq + 1));
    }
    rest = rest.slice(end + 1);
  }
  let prefix: string | null = null;
  if (rest.startsWith(":")) {
    const end = rest.indexOf(" ");
    prefix = rest.slice(1, end);
    rest = rest.slice(end + 1);
  }
  const trailingAt = rest.indexOf(" :");
  const head = trailingAt === -1 ? rest : rest.slice(0, trailingAt);
  const [command = "", ...params] = head.split(" ").filter(Boolean);
  if (trailingAt !== -1) params.push(rest.slice(trailingAt + 2));
  else if (rest.startsWith(":")) params.push(rest.slice(1));
  return { tags, prefix, command, params };
}

const ACTION = /^\u0001ACTION (.*)\u0001$/s;

/** The chat message of a PRIVMSG (or a USERNOTICE with a message); null for anything else. */
export function toChatMessage(m: IrcMessage): TwitchChatMessage | null {
  if (m.command !== "PRIVMSG") return null;
  const raw = m.params[1] ?? "";
  const action = ACTION.exec(raw);
  const text = action?.[1] ?? raw;
  const login = m.prefix?.split("!")[0] ?? "";
  return {
    id: m.tags.id ?? `${login}-${m.tags["tmi-sent-ts"] ?? Date.now()}`,
    login,
    displayName: m.tags["display-name"] || login,
    color: m.tags.color || null,
    badges: m.tags.badges ? m.tags.badges.split(",").filter(Boolean) : [],
    text,
    emotes: emotesOf(m.tags.emotes ?? "", text),
    action: action !== null,
    sentAt: Number(m.tags["tmi-sent-ts"]) || Date.now(),
  };
}

/** `25:0-4,12-16/1902:6-10` → one entry per emote id, named by its first place. Positions count code points, not UTF-16 units. */
function emotesOf(tag: string, text: string): Array<{ id: string; name: string }> {
  if (!tag) return [];
  const chars = Array.from(text);
  const found: Array<{ id: string; name: string; at: number }> = [];
  for (const entry of tag.split("/")) {
    const [id, ranges] = entry.split(":");
    const [first] = (ranges ?? "").split(",");
    const [start, end] = (first ?? "").split("-").map(Number);
    if (!id || start === undefined || end === undefined || !Number.isInteger(start) || !Number.isInteger(end) || end < start) continue;
    found.push({ id, name: chars.slice(start, end + 1).join(""), at: start });
  }
  return found.sort((a, b) => a.at - b.at).map(({ id, name }) => ({ id, name }));
}

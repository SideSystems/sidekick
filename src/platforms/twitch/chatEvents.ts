/**
 * Twitch chat (IRC) as the app's chat events, so the Kick chat's whole UI (replies, user cards, sub and raid notices, deletions)
 * works on Twitch channels too.
 */
import type { ChatBadge, ChatEvent, ChatMessage, MessagePart } from "@/kick/types";
import type { IrcMessage } from "./irc";
import { toChatMessage } from "./irc";

export interface EventContext {
  /** A badge (`set/version`) as an image, once the channel's badges are known. */
  badge(key: string): ChatBadge | null;
}

export function emoteUrl(id: string): string {
  return `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark/1.0`;
}

/** Twitch's classic smileys by emote id. */
const SMILEYS: ReadonlyArray<[id: string, word: RegExp]> = [
  ["1", /^:-?\)$/],
  ["2", /^:-?\($/],
  ["3", /^:-?D$/],
  ["4", /^>\($/],
  ["5", /^:-?[zZ|]$/],
  ["6", /^[oO][_.][oO]$/],
  ["7", /^B-?\)$/],
  ["8", /^:-?[oO]$/],
  ["9", /^<3$/],
  ["10", /^:-?[\\/]$/],
  ["11", /^;-?\)$/],
  ["12", /^:-?[pP]$/],
  ["13", /^;-?[pP]$/],
  ["14", /^R-?\)$/],
];

/** The smileys in a text we send: Twitch marks them for everyone else, but does not send our own message back. */
export function smileysOf(text: string): Array<{ id: string; name: string }> {
  return text.split(/\s+/).flatMap((name) => {
    const id = SMILEYS.find(([, word]) => word.test(name))?.[0];
    return id ? [{ id, name }] : [];
  });
}

/** Text with Twitch's emotes (by word) as emote parts. Other emotes (7TV, BTTV, FFZ) are words the chat's catalog draws. */
export function partsOf(text: string, emotes: ReadonlyArray<{ id: string; name: string }>): MessagePart[] {
  if (emotes.length === 0) return text ? [{ type: "text", text }] : [];
  const byName = new Map(emotes.map((e) => [e.name, e.id]));
  const parts: MessagePart[] = [];
  for (const piece of text.split(/(\s+)/)) {
    const id = byName.get(piece);
    if (id) parts.push({ type: "emote", name: piece, url: emoteUrl(id) });
    else if (piece) {
      const last = parts.at(-1);
      if (last?.type === "text") last.text += piece;
      else parts.push({ type: "text", text: piece });
    }
  }
  return parts;
}

function badgesOf(tag: string | undefined, ctx: EventContext): ChatBadge[] {
  return (tag ?? "")
    .split(",")
    .filter(Boolean)
    .flatMap((key) => {
      const badge = ctx.badge(key);
      return badge ? [badge] : [];
    });
}

function base(m: IrcMessage, ctx: EventContext, id: string): ChatMessage {
  const login = m.prefix?.split("!")[0] ?? m.tags.login ?? "";
  return {
    id,
    createdAt: Number(m.tags["tmi-sent-ts"]) || Date.now(),
    sender: {
      id: Number(m.tags["user-id"]) || 0,
      username: m.tags["display-name"] || m.tags.login || login,
      login: m.tags.login || login,
      color: m.tags.color || null,
      roles: [],
      badges: badgesOf(m.tags.badges, ctx),
    },
    parts: [],
    replyTo: null,
    deleted: false,
  };
}

const num = (value: string | undefined): number => Number(value) || 0;

export function toChatEvents(m: IrcMessage, ctx: EventContext): ChatEvent[] {
  switch (m.command) {
    case "PRIVMSG": {
      const chat = toChatMessage(m);
      if (!chat) return [];
      const message = base(m, ctx, chat.id);
      let text = chat.text;
      const parentId = m.tags["reply-parent-msg-id"];
      if (parentId) {
        const parentName = m.tags["reply-parent-display-name"] ?? m.tags["reply-parent-user-login"] ?? "";
        message.replyTo = { id: parentId, username: parentName, text: m.tags["reply-parent-msg-body"] ?? "" };
        // Twitch starts a reply's text with "@name "; the reply line above already says who.
        const lead = `@${parentName} `;
        if (text.toLowerCase().startsWith(lead.toLowerCase())) text = text.slice(lead.length);
      }
      message.parts = partsOf(text, chat.emotes);
      return [{ type: "message", message }];
    }
    case "USERNOTICE": {
      const kind = m.tags["msg-id"];
      const message = base(m, ctx, m.tags.id ?? `notice-${Date.now()}`);
      message.parts = partsOf(m.params[1] ?? "", []);
      if (kind === "sub" || kind === "resub") {
        message.sub = {
          kind: kind === "sub" ? "new" : "resub",
          months: num(m.tags["msg-param-cumulative-months"]),
          recipients: [],
          count: 1,
          total: null,
          header: false,
        };
      } else if (kind === "subgift" || kind === "anonsubgift") {
        const recipient = m.tags["msg-param-recipient-display-name"] ?? m.tags["msg-param-recipient-user-name"] ?? "";
        const total = num(m.tags["msg-param-sender-count"]);
        message.sub = { kind: "gift", months: 1, recipients: recipient ? [recipient] : [], count: 1, total: total || null, header: false };
      } else if (kind === "submysterygift" || kind === "anonsubmysterygift") {
        const total = num(m.tags["msg-param-sender-count"]);
        message.sub = {
          kind: "gift",
          months: 1,
          recipients: [],
          count: num(m.tags["msg-param-mass-gift-count"]),
          total: total || null,
          header: true,
        };
      } else if (kind === "raid") {
        message.sender.username = m.tags["msg-param-displayName"] || message.sender.username;
        message.raid = { viewers: num(m.tags["msg-param-viewerCount"]) };
      } else if (!message.parts.length) {
        // Announcements and the like without text of their own: Twitch's system line says it.
        const system = m.tags["system-msg"];
        if (!system) return [];
        message.parts = [{ type: "text", text: system }];
      }
      return [{ type: "message", message }];
    }
    case "CLEARMSG": {
      const id = m.tags["target-msg-id"];
      return id ? [{ type: "deleted", messageId: id }] : [];
    }
    case "CLEARCHAT": {
      const userId = Number(m.tags["target-user-id"]);
      if (m.params[1] && userId) return [{ type: "user_banned", userId }];
      return m.params[1] ? [] : [{ type: "cleared" }];
    }
    default:
      return [];
  }
}

/**
 * A Twitch channel's chat in the app's chat buffer, so ChatPanel (replies, user cards, sub and raid notices, the list itself) works
 * on Twitch as on Kick. The connection is the Twitch IRC client; what it reads becomes chat events (see platforms/twitch/chatEvents).
 */
import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import type { ChatBadge, ChatMessage } from "@/kick/types";
import { parseChannelKey } from "@/lib/channelKey";
import { TwitchChatClient } from "@/platforms/twitch/chatClient";
import { partsOf, smileysOf, toChatEvents, type EventContext } from "@/platforms/twitch/chatEvents";
import type { Badge } from "@/platforms/twitch/emotes";
import { parseIrc } from "@/platforms/twitch/irc";
import { useTwitchSession } from "@/platforms/twitch/session";
import { ChatBuffer } from "./chatBuffer";

const RECENT_URL = "https://recent-messages.robotty.de/api/v2/recent-messages/";
const RECENT_LIMIT = 100;

interface TwitchChat {
  buffer: ChatBuffer;
  client: TwitchChatClient;
  badge(key: string): ChatBadge | null;
}

/** The open Twitch chats by channel key, for the message box (it sends through the chat's own connection). */
const useOpenChats = create<{ chats: Record<string, TwitchChat> }>(() => ({ chats: {} }));

export function badgeOf(badges: ReadonlyMap<string, Badge>, key: string): ChatBadge | null {
  const badge = badges.get(key);
  return badge ? { name: badge.title, imageUrl: badge.url } : null;
}

/** What chat said before it opened (a third-party log of Twitch chat), so it does not start empty. */
async function recentMessages(login: string, ctx: EventContext): Promise<ChatMessage[]> {
  const response = await fetch(`${RECENT_URL}${login}?limit=${RECENT_LIMIT}`);
  if (!response.ok) return [];
  const body = (await response.json()) as { messages?: unknown };
  const lines = Array.isArray(body.messages) ? body.messages.filter((l): l is string => typeof l === "string") : [];
  return lines.flatMap((line) => {
    const m = parseIrc(line);
    return m ? toChatEvents(m, ctx).flatMap((e) => (e.type === "message" ? [e.message] : [])) : [];
  });
}

/** Opens the channel's Twitch chat while mounted (an empty key opens nothing); reconnects when the user signs in or out of Twitch. */
export function useTwitchChatBuffer(key: string, badges: ReadonlyMap<string, Badge>): ChatBuffer | null {
  const login = parseChannelKey(key).slug;
  const signedIn = useTwitchSession((s) => (s.phase === "signed-in" ? s.login : null));
  const badgesRef = useRef(badges);
  badgesRef.current = badges;
  const [buffer, setBuffer] = useState<ChatBuffer | null>(null);

  useEffect(() => {
    if (!key) {
      setBuffer(null);
      return;
    }
    const created = new ChatBuffer();
    const ctx: EventContext = { badge: (k) => badgeOf(badgesRef.current, k) };
    const client = new TwitchChatClient(login, {
      onMessages: () => undefined,
      onState: (state) => created.setStatus(state),
      onIrc: (m) => {
        for (const event of toChatEvents(m, ctx)) created.push(event);
        // The client takes in who the user is right after this; then draw it again where it shows.
        if (m.command === "USERSTATE")
          queueMicrotask(() =>
            useOpenChats.setState((s) => {
              const chat = s.chats[key];
              return chat?.client === client ? { chats: { ...s.chats, [key]: { ...chat } } } : s;
            }),
          );
      },
    });
    client.connect();
    void recentMessages(login, ctx).then(
      (history) => created.addHistory(history),
      () => undefined,
    );
    useOpenChats.setState((s) => ({ chats: { ...s.chats, [key]: { buffer: created, client, badge: ctx.badge } } }));
    setBuffer(created);
    return () => {
      client.close();
      created.dispose();
      useOpenChats.setState((s) => {
        const { [key]: _gone, ...rest } = s.chats;
        return { chats: rest };
      });
    };
  }, [key, login, signedIn]);

  return buffer;
}

/**
 * Sends to a Twitch chat that is open, as a reply when `replyTo` is given. Twitch does not echo a client's own messages, so the
 * message is put in the chat here. False when it did not go out (not signed in, not connected, or the chat is not open).
 */
export async function sendTwitchMessage(
  key: string,
  text: string,
  replyTo: { id: string; username: string; text: string } | null,
): Promise<boolean> {
  const chat = useOpenChats.getState().chats[key];
  if (!chat) return false;
  const self = chat.client.self;
  if (!(await chat.client.send(text, replyTo?.id))) return false;
  const session = useTwitchSession.getState();
  if (self) {
    chat.buffer.push({
      type: "message",
      message: {
        id: `own-${Date.now()}`,
        createdAt: Date.now(),
        sender: {
          id: session.phase === "signed-in" ? Number(session.userId) : 0,
          username: self.displayName,
          color: self.color,
          roles: [],
          badges: self.badges.flatMap((b) => chat.badge(b) ?? []),
        },
        parts: partsOf(text.trim(), smileysOf(text)),
        replyTo,
        deleted: false,
      },
    });
  }
  return true;
}

/** The badges Twitch shows next to the user's name in this open chat. */
export function useOwnTwitchBadges(key: string): ChatBadge[] {
  const chat = useOpenChats((s) => s.chats[key]);
  return chat?.client.self?.badges.flatMap((b) => chat.badge(b) ?? []) ?? [];
}

/** Joins the open chats again, to learn the badges the user just chose on twitch.tv. */
export function refreshOwnTwitchBadges(): void {
  for (const chat of Object.values(useOpenChats.getState().chats)) chat.client.reconnect();
}

/** Puts a new name colour into the open chats, so the user's next message already has it. */
export function applyOwnTwitchColor(color: string): void {
  for (const chat of Object.values(useOpenChats.getState().chats)) chat.client.setColor(color);
}

/** Whether the Twitch chat of this channel can be written in now. */
export function useCanSendTwitch(key: string): boolean {
  return useOpenChats((s) => s.chats[key] !== undefined) && useTwitchSession((s) => s.phase === "signed-in");
}

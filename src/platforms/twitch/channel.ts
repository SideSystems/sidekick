import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { ChatBadge } from "@/kick/types";
import type { ChannelUser } from "@/kick/unofficial/channelUser";
import { twitchGql } from "./gql";
import type { LiveStream } from "@/kick/types";
import type { ChannelIdentity } from "@/features/library/library";
import { isTwitchLogin } from "@/lib/channelKey";
import { getTwitchUsers } from "./live";

const POLL_MS = 60_000;

export interface TwitchChannel {
  identity: ChannelIdentity;
  /** null while offline. */
  stream: LiveStream | null;
}

/** A Twitch channel's identity and live stream; `data` is null when no such channel exists. */
export function useTwitchChannel(login: string) {
  return useQuery({
    queryKey: ["twitch-channel", login],
    queryFn: async (): Promise<TwitchChannel | null> => {
      if (!isTwitchLogin(login)) return null;
      const { identities, streams } = await getTwitchUsers([login]);
      const identity = identities[0];
      return identity ? { identity, stream: streams[0] ?? null } : null;
    },
    enabled: login !== "",
    staleTime: 30_000,
    refetchInterval: POLL_MS,
  });
}

/** `name`, `twitch.tv/name` or a full channel URL → the login; null for anything else (videos, clips, directory…). */
export function twitchLoginFrom(input: string): string | null {
  const trimmed = input
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.|m\.)?twitch\.tv\//i, "");
  if (trimmed.includes("/") && !/^[^/]+\/?$/.test(trimmed)) return null;
  const login = trimmed.replace(/\/$/, "").toLowerCase();
  const reserved = new Set([
    "directory",
    "videos",
    "settings",
    "downloads",
    "jobs",
    "p",
    "search",
    "subscriptions",
    "inventory",
    "wallet",
    "drops",
  ]);
  return isTwitchLogin(login) && !reserved.has(login) ? login : null;
}

/** The channel key of a twitch.tv channel link (opened in the app); null for any other link. */
export function twitchKeyFromUrl(url: string): string | null {
  try {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || !/^((www|m)\.)?twitch\.tv$/i.test(hostname)) return null;
  } catch {
    return null;
  }
  const login = twitchLoginFrom(url);
  return login ? `twitch:${login}` : null;
}

/** The identity of a Twitch channel by name or link; null when there is no such channel. */
export async function resolveTwitchChannel(input: string): Promise<ChannelIdentity | null> {
  const login = twitchLoginFrom(input);
  if (!login) return null;
  return (await getTwitchUsers([login])).identities[0] ?? null;
}

const CardUserSchema = z.object({
  data: z.object({
    user: z
      .object({ id: z.string(), login: z.string(), displayName: z.string(), profileImageURL: z.string().nullable(), createdAt: z.string() })
      .nullable(),
  }),
});

/** A Twitch chatter for the chat's user card. Twitch keeps follow dates and sub months from anonymous GQL, so those stay empty. */
export function parseTwitchCardUser(raw: unknown, badges: ChatBadge[]): ChannelUser | null {
  const parsed = CardUserSchema.safeParse(raw);
  const user = parsed.success ? parsed.data.data.user : null;
  if (!user) return null;
  return {
    id: Number(user.id),
    username: user.displayName,
    slug: user.login,
    avatarUrl: user.profileImageURL,
    badges,
    followingSince: null,
    subscribedMonths: 0,
    accountCreated: Date.parse(user.createdAt) || null,
    role: null,
    ban: null,
  };
}

const CARD_QUERY = `query Card($login: String!) { user(login: $login) { id login displayName profileImageURL(width: 150) createdAt } }`;

export async function getTwitchCardUser(username: string, badges: ChatBadge[]): Promise<ChannelUser> {
  const user = parseTwitchCardUser(await twitchGql(CARD_QUERY, { login: username.toLowerCase() }), badges);
  if (!user) throw new Error("No such Twitch user");
  return user;
}

/** What a Twitch channel's chat draws beyond text: BTTV, FFZ and 7TV words, Twitch's own emotes, and badges. All public, no sign-in. */
import { z } from "zod";
import type { Emote, EmoteSet, WordLookup } from "@/kick/emotes";
import { getSevenTvChannel, getSevenTvGlobal } from "@/kick/thirdParty/sevenTv";
import { twitchGql } from "./gql";

const BTTV = "https://api.betterttv.net/3/cached";

const emote = (name: string, url: string, previewUrl: string, source: Emote["source"]): Emote => ({
  name,
  url,
  previewUrl,
  source,
  zeroWidth: false,
  kickId: null,
  locked: false,
});

export function twitchEmote(id: string, name: string): Emote {
  const base = `https://static-cdn.jtvnw.net/emoticons/v2/${id}/default/dark`;
  return emote(name, `${base}/1.0`, `${base}/3.0`, "twitch");
}

const BttvEmoteSchema = z.object({ id: z.string(), code: z.string() });
const BttvSchema = z.union([
  z.array(BttvEmoteSchema),
  z.object({ channelEmotes: z.array(BttvEmoteSchema).default([]), sharedEmotes: z.array(BttvEmoteSchema).default([]) }),
]);

/** BTTV's channel answer (channel + shared emotes) or its global list. */
export function parseBttv(raw: unknown): Emote[] {
  const parsed = BttvSchema.safeParse(raw);
  if (!parsed.success) return [];
  const list = Array.isArray(parsed.data) ? parsed.data : [...parsed.data.channelEmotes, ...parsed.data.sharedEmotes];
  return list.map((e) => emote(e.code, `https://cdn.betterttv.net/emote/${e.id}/1x`, `https://cdn.betterttv.net/emote/${e.id}/3x`, "bttv"));
}

const FfzSchema = z.array(z.object({ code: z.string(), images: z.record(z.string(), z.string().nullable()) }));

/** FFZ emotes as BTTV caches them. */
export function parseFfz(raw: unknown): Emote[] {
  const parsed = FfzSchema.safeParse(raw);
  if (!parsed.success) return [];
  return parsed.data.flatMap((e) => {
    const small = e.images["1x"];
    return small ? [emote(e.code, small, e.images["4x"] ?? e.images["2x"] ?? small, "ffz")] : [];
  });
}

export interface Badge {
  url: string;
  title: string;
}

const BadgeSchema = z.object({ setID: z.string(), version: z.string(), imageURL: z.string(), title: z.string() });
const BadgesSchema = z.object({
  data: z.object({ badges: z.array(BadgeSchema).nullish(), user: z.object({ broadcastBadges: z.array(BadgeSchema).nullish() }).nullish() }),
});

/** Badges by `set/version`; the channel's own (sub, bits) replace the global ones of the same name. */
export function parseBadges(raw: unknown): Map<string, Badge> {
  const parsed = BadgesSchema.safeParse(raw);
  const badges = new Map<string, Badge>();
  if (!parsed.success) return badges;
  for (const b of [...(parsed.data.data.badges ?? []), ...(parsed.data.data.user?.broadcastBadges ?? [])]) {
    badges.set(`${b.setID}/${b.version}`, { url: b.imageURL, title: b.title });
  }
  return badges;
}

const BADGES_QUERY = `query Badges($login: String!) {
  badges { setID version imageURL(size: NORMAL) title }
  user(login: $login) { broadcastBadges { setID version imageURL(size: NORMAL) title } }
}`;

const getJson = (url: string) => fetch(url).then((r) => (r.ok ? r.json() : null));

export interface TwitchChatExtras {
  words: Map<string, Emote>;
  badges: Map<string, Badge>;
}

/** Everything a channel's chat draws. A source that fails is skipped; chat still works without it. */
export async function loadTwitchChatExtras(login: string, userId: number): Promise<TwitchChatExtras> {
  const [sevenGlobal, sevenChannel, bttvGlobal, bttvChannel, ffz, badges] = await Promise.all([
    getSevenTvGlobal().catch(() => null),
    getSevenTvChannel(userId, "twitch").catch(() => null),
    getJson(`${BTTV}/emotes/global`).then(parseBttv, () => []),
    getJson(`${BTTV}/users/twitch/${userId}`).then(parseBttv, () => []),
    getJson(`${BTTV}/frankerfacez/users/twitch/${userId}`).then(parseFfz, () => []),
    twitchGql(BADGES_QUERY, { login }).then(parseBadges, () => new Map<string, Badge>()),
  ]);
  const words = new Map<string, Emote>();
  // Later sources win, as in BTTV/7TV clients: global first, the channel's own last.
  for (const e of [...(sevenGlobal?.emotes ?? []), ...bttvGlobal, ...ffz, ...bttvChannel, ...(sevenChannel?.emotes ?? [])])
    words.set(e.name, e);
  return { words, badges };
}

/** The channel's words with this message's Twitch emotes on top (Twitch tells per message which words are its emotes). */
export function wordsForMessage(words: ReadonlyMap<string, Emote>, emotes: ReadonlyArray<{ id: string; name: string }>): WordLookup {
  if (emotes.length === 0) return words;
  const own = new Map(emotes.map((e) => [e.name, twitchEmote(e.id, e.name)]));
  return {
    get: (name) => own.get(name) ?? words.get(name),
    size: words.size + [...own.keys()].filter((name) => !words.has(name)).length,
  };
}

/** The BTTV and FFZ emote sets of a Twitch channel, plus BTTV's global one, for the chat's emote catalog and picker. */
export async function loadTwitchEmoteSets(userId: number): Promise<EmoteSet[]> {
  const [bttvChannel, ffz, bttvGlobal] = await Promise.all([
    getJson(`${BTTV}/users/twitch/${userId}`).then(parseBttv, () => []),
    getJson(`${BTTV}/frankerfacez/users/twitch/${userId}`).then(parseFfz, () => []),
    getJson(`${BTTV}/emotes/global`).then(parseBttv, () => []),
  ]);
  const set = (id: string, label: string, source: EmoteSet["source"], emotes: Emote[]): EmoteSet[] =>
    emotes.length ? [{ id, label, source, iconUrl: null, emotes }] : [];
  return [
    ...set("bttv-channel", "BTTV · Channel", "bttv", bttvChannel),
    ...set("ffz-channel", "FFZ · Channel", "ffz", ffz),
    ...set("bttv-global", "BTTV · Global", "bttv", bttvGlobal),
  ];
}

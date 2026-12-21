/**
 * 7TV (public API, CORS-enabled): the global emote set and a Kick channel's
 * set, looked up by the broadcaster's Kick user id.
 */
import { z } from "zod";
import type { Emote, EmoteSet } from "@/kick/emotes";

const API = "https://7tv.io/v3";
const CDN_HOST = "cdn.7tv.app";

const SevenTvEmoteSchema = z.object({
  id: z.string().regex(/^\w{1,40}$/),
  name: z.string().min(1).max(100),
  flags: z.number().nullish(),
  data: z
    .object({
      flags: z.number().nullish(),
      host: z.object({ url: z.string(), files: z.array(z.object({ name: z.string() })).nullish() }).nullish(),
    })
    .nullish(),
});

const SetSchema = z.object({ id: z.string().nullish(), emotes: z.array(z.unknown()).nullish() });
const UserSchema = z.object({ emote_set: SetSchema.nullish() });

/** Active-emote flag 1 or emote flag 256 (set by the author): overlays the previous emote. */
function isZeroWidth(flags: number | null | undefined, dataFlags: number | null | undefined): boolean {
  return ((flags ?? 0) & 1) !== 0 || ((dataFlags ?? 0) & 256) !== 0;
}

function normalizeHost(raw: string | null | undefined, id: string): string {
  if (!raw) return `https://${CDN_HOST}/emote/${id}`;
  return raw.startsWith("//") ? `https:${raw}` : raw;
}

function pickWebpFiles(files: readonly { name: string }[] | null | undefined): { small: string; large: string } {
  const webps = (files ?? [])
    .map((f) => f.name)
    .filter((n) => /^\dx\.webp$/.test(n))
    .sort();
  if (webps.length === 0) return { small: "1x.webp", large: "4x.webp" };
  return { small: webps[0]!, large: webps[webps.length - 1]! };
}

export function parseSevenTvEmotes(raw: unknown, source: "7tv-channel" | "7tv-global"): Emote[] {
  const set = SetSchema.safeParse(raw);
  if (!set.success) return [];
  const seen = new Set<string>();
  return (set.data.emotes ?? []).flatMap((item) => {
    const parsed = SevenTvEmoteSchema.safeParse(item);
    if (!parsed.success) return [];
    const { id, name, flags, data } = parsed.data;
    // Names are words in chat; anything with whitespace can't be typed. A set
    // can hold two emotes of the same name; chat shows the first.
    if (/\s/.test(name) || seen.has(name)) return [];
    seen.add(name);
    const host = normalizeHost(data?.host?.url, id);
    try {
      const url = new URL(host);
      if (url.protocol !== "https:" || url.hostname !== CDN_HOST) return [];
    } catch {
      return [];
    }
    const { small, large } = pickWebpFiles(data?.host?.files);
    return [
      {
        name,
        url: `${host}/${small}`,
        previewUrl: `${host}/${large}`,
        source,
        zeroWidth: isZeroWidth(flags, data?.flags),
        kickId: null,
        locked: false,
      },
    ];
  });
}

const ChangeSchema = z.object({ key: z.string().nullish(), old_value: z.unknown().nullish(), value: z.unknown().nullish() });
const EmoteRefSchema = z.object({ id: z.string().min(1), name: z.string().min(1).nullish() });
const EventBodySchema = z.object({
  actor: z.object({ username: z.string().nullish(), display_name: z.string().nullish() }).nullish(),
  pushed: z.array(ChangeSchema).nullish(),
  pulled: z.array(ChangeSchema).nullish(),
  updated: z.array(ChangeSchema).nullish(),
});

export interface SevenTvChange {
  action: "added" | "removed" | "renamed";
  name: string;
  oldName: string | null;
  emote: Emote;
  actor: string | null;
}

const isEmotesChange = (c: z.infer<typeof ChangeSchema>) => c.key == null || c.key === "emotes";

/**
 * Applies an `emote_set.update` event to the set in hand (added, removed, renamed) so a change shows at once: 7TV's
 * lookup by user lags behind its events. Null when the event touched emotes but carried no usable change (caller then refetches).
 */
export function applySevenTvChange(set: EmoteSet, body: unknown): { set: EmoteSet; changes: SevenTvChange[] } | null {
  const parsed = EventBodySchema.safeParse(body);
  if (!parsed.success) return null;
  const pushed = (parsed.data.pushed ?? []).filter(isEmotesChange);
  const pulled = (parsed.data.pulled ?? []).filter(isEmotesChange);
  const updated = (parsed.data.updated ?? []).filter(isEmotesChange);
  if (!pushed.length && !pulled.length && !updated.length) return null;
  const { actor } = parsed.data;
  const who = actor?.display_name ?? actor?.username ?? null;
  // The set's emotes carry no id of their own: it is in their url.
  const idOf = (url: string) => url.split("/emote/")[1]?.split("/")[0] ?? "";
  const byId = new Map(set.emotes.map((e) => [idOf(e.url), e]));
  const byName = new Map(set.emotes.map((e) => [e.name, e]));
  const findOld = (raw: unknown): { id: string; emote: Emote } | null => {
    const ref = EmoteRefSchema.safeParse(raw);
    if (!ref.success) return null;
    const hit = byId.get(ref.data.id) ?? (ref.data.name ? byName.get(ref.data.name) : undefined);
    return hit ? { id: idOf(hit.url) || ref.data.id, emote: hit } : null;
  };

  const changes: SevenTvChange[] = [];
  const gone = new Set<string>();
  for (const c of pulled) {
    const old = findOld(c.old_value);
    if (!old) continue;
    gone.add(old.id);
    changes.push({ action: "removed", name: old.emote.name, oldName: null, emote: old.emote, actor: who });
  }
  const renamed = new Map<string, string>();
  for (const c of updated) {
    const named = EmoteRefSchema.safeParse(c.value);
    const old = findOld(c.old_value);
    if (!old || !named.success || !named.data.name || named.data.name === old.emote.name) continue;
    renamed.set(old.id, named.data.name);
    changes.push({
      action: "renamed",
      name: named.data.name,
      oldName: old.emote.name,
      emote: { ...old.emote, name: named.data.name },
      actor: who,
    });
  }

  const parsedAdded = parseSevenTvEmotes({ emotes: pushed.map((c) => c.value) }, "7tv-channel");
  const addedNames = new Set(parsedAdded.map((e) => e.name));
  const kept = set.emotes.flatMap((e) => {
    const id = idOf(e.url);
    if (gone.has(id)) return [];
    const name = renamed.get(id) ?? e.name;
    // If a pushed emote replaces an existing emote of the same name, drop the stale copy so the new one wins.
    if (addedNames.has(name)) return [];
    return [name !== e.name ? { ...e, name } : e];
  });
  for (const e of parsedAdded) changes.push({ action: "added", name: e.name, oldName: null, emote: e, actor: who });
  if (changes.length === 0) return null;
  return { set: { ...set, emotes: [...kept, ...parsedAdded] }, changes };
}

export async function getSevenTvGlobal(): Promise<EmoteSet | null> {
  const res = await fetch(`${API}/emote-sets/global`);
  if (!res.ok) throw new Error(`7TV answered ${res.status}`);
  const emotes = parseSevenTvEmotes(await res.json(), "7tv-global");
  return emotes.length ? { id: "7tv-global", label: "7TV Global", source: "7tv-global", iconUrl: null, emotes } : null;
}

/** Direct emote-set lookup by 7TV set id: avoids the cache lag of `/v3/users/{platform}/{id}`. */
export async function getSevenTvEmoteSet(remoteId: string): Promise<EmoteSet | null> {
  const res = await fetch(`${API}/emote-sets/${encodeURIComponent(remoteId)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`7TV answered ${res.status}`);
  const emotes = parseSevenTvEmotes(await res.json(), "7tv-channel");
  return { id: "7tv-channel", label: "7TV Channel", source: "7tv-channel", iconUrl: null, emotes, remoteId };
}

/** null when the channel hasn't linked 7TV (a 404); any other failure throws, so the status can tell the two apart. */
export async function getSevenTvChannel(kickUserId: number, platform: "kick" | "twitch" = "kick"): Promise<EmoteSet | null> {
  const res = await fetch(`${API}/users/${platform}/${kickUserId}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`7TV answered ${res.status}`);
  const user = UserSchema.safeParse(await res.json());
  if (!user.success || !user.data.emote_set) return null;
  const emotes = parseSevenTvEmotes(user.data.emote_set, "7tv-channel");
  const remoteId = user.data.emote_set.id ?? undefined;
  return emotes.length || remoteId
    ? { id: "7tv-channel", label: "7TV Channel", source: "7tv-channel", iconUrl: null, emotes, remoteId }
    : null;
}

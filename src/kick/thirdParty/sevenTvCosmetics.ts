/**
 * 7TV cosmetics for Kick and Twitch chatters: name paints (gradients/images over the
 * username), badges and personal emotes. Users are looked up by platform and user id
 * through 7TV's v4 GraphQL API in batches; paint and badge definitions come
 * from the v3 API, once per id.
 */
import { z } from "zod";
import type { Emote } from "@/kick/emotes";
import { parseChannelKey } from "@/lib/channelKey";

const V4_GQL = "https://api.7tv.app/v4/gql";
const V3_GQL = "https://7tv.io/v3/gql";
const CDN_HOST = "cdn.7tv.app";

/** CSS for a painted username (applied with background-clip: text). */
export interface PaintStyle {
  backgroundImage: string;
  backgroundSize: string;
  filter: string;
}

export interface SevenTvBadge {
  url: string;
  tooltip: string;
}

export interface SevenTvCosmetics {
  paint: PaintStyle | null;
  badge: SevenTvBadge | null;
  /** The user's personal emotes, rendered in their messages only. */
  personal: Emote[];
}

const PaintSchema = z.object({
  id: z.string(),
  function: z.enum(["LINEAR_GRADIENT", "RADIAL_GRADIENT", "URL"]).catch("LINEAR_GRADIENT"),
  color: z.number().nullish(),
  angle: z.number().nullish(),
  shape: z.string().nullish(),
  image_url: z.string().nullish(),
  repeat: z.boolean().nullish(),
  stops: z.array(z.object({ at: z.number(), color: z.number() })).nullish(),
  shadows: z.array(z.object({ x_offset: z.number(), y_offset: z.number(), radius: z.number(), color: z.number() })).nullish(),
});

const BadgeSchema = z.object({ id: z.string(), tooltip: z.string().max(100), host: z.object({ url: z.string() }) });

const UserSchema = z.object({
  style: z.object({ activePaintId: z.string().nullish(), activeBadgeId: z.string().nullish() }).nullish(),
  personalEmoteSet: z
    .object({
      emotes: z
        .object({
          items: z.array(
            z.object({
              alias: z.string().min(1).max(100),
              flags: z.object({ zeroWidth: z.boolean().nullish() }).nullish(),
              emote: z.object({ id: z.string().regex(/^\w{1,40}$/) }),
            }),
          ),
        })
        .nullish(),
    })
    .nullish(),
});

/** 7TV packs colours as RGBA in a signed 32-bit int. */
export function rgba(color: number): string {
  const n = color >>> 0;
  return `rgba(${(n >>> 24) & 255}, ${(n >>> 16) & 255}, ${(n >>> 8) & 255}, ${((n & 255) / 255).toFixed(3)})`;
}

function onCdn(url: string): string | null {
  try {
    const parsed = new URL(url.startsWith("//") ? `https:${url}` : url);
    return parsed.protocol === "https:" && parsed.hostname === CDN_HOST ? parsed.href : null;
  } catch {
    return null;
  }
}

export function paintToStyle(raw: unknown): PaintStyle | null {
  const parsed = PaintSchema.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data;
  const stops = [...(p.stops ?? [])]
    .sort((a, b) => a.at - b.at)
    .map((s) => `${rgba(s.color)} ${(s.at * 100).toFixed(1)}%`)
    .join(", ");
  const prefix = p.repeat ? "repeating-" : "";
  let image = "";
  let size = "100% 100%";
  const imageUrl = p.image_url ? onCdn(p.image_url) : null;
  if (p.function === "URL" && imageUrl) {
    image = `url("${imageUrl}")`;
    size = "cover";
  } else if (p.function === "LINEAR_GRADIENT" && stops) {
    image = `${prefix}linear-gradient(${p.angle ?? 90}deg, ${stops})`;
  } else if (p.function === "RADIAL_GRADIENT" && stops) {
    image = `${prefix}radial-gradient(${p.shape === "ellipse" ? "ellipse" : "circle"}, ${stops})`;
  } else if (p.color != null) {
    image = `linear-gradient(${rgba(p.color)}, ${rgba(p.color)})`;
  }
  if (!image) return null;
  const filter =
    (p.shadows ?? []).map((s) => `drop-shadow(${s.x_offset}px ${s.y_offset}px ${s.radius}px ${rgba(s.color)})`).join(" ") || "none";
  return { backgroundImage: image, backgroundSize: size, filter };
}

export function parseBadge(raw: unknown): SevenTvBadge | null {
  const parsed = BadgeSchema.safeParse(raw);
  if (!parsed.success) return null;
  const base = onCdn(parsed.data.host.url);
  return base ? { url: `${base}/1x.webp`, tooltip: parsed.data.tooltip } : null;
}

async function gql<T>(url: string, query: string): Promise<T | null> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query }) });
  if (!res.ok) throw new Error(`7TV ${res.status}`);
  const body = (await res.json()) as { data?: T };
  return body.data ?? null;
}

const MAX_DEFINITIONS = 2_000;
const paints = new Map<string, PaintStyle | null>();
const badges = new Map<string, SevenTvBadge | null>();

function putBounded<V>(map: Map<string, V>, key: string, value: V): void {
  if (map.size >= MAX_DEFINITIONS && !map.has(key)) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

async function loadDefinitions(paintIds: string[], badgeIds: string[]): Promise<void> {
  const ids = [...paintIds, ...badgeIds];
  if (ids.length === 0) return;
  const query = `{ cosmetics(list: ${JSON.stringify(ids)}) { paints { id function color angle shape image_url repeat stops { at color } shadows { x_offset y_offset radius color } } badges { id tooltip host { url } } } }`;
  const data = await gql<{ cosmetics?: { paints?: unknown[]; badges?: unknown[] } }>(V3_GQL, query);
  for (const id of paintIds) putBounded(paints, id, null);
  for (const id of badgeIds) putBounded(badges, id, null);
  for (const raw of data?.cosmetics?.paints ?? []) {
    const id = (raw as { id?: unknown }).id;
    if (typeof id === "string") putBounded(paints, id, paintToStyle(raw));
  }
  for (const raw of data?.cosmetics?.badges ?? []) {
    const id = (raw as { id?: unknown }).id;
    if (typeof id === "string") putBounded(badges, id, parseBadge(raw));
  }
}

/** User ids, keyed like channels (`123` on Kick, `twitch:123`) → cosmetics (null when the user has none). For a batch resolver. */
export async function fetchSevenTvCosmetics(userKeys: string[]): Promise<Map<string, SevenTvCosmetics | null>> {
  const ids = userKeys.filter((key) => /^\d{1,12}$/.test(parseChannelKey(key).slug));
  const fields =
    "style { activePaintId activeBadgeId } personalEmoteSet { emotes(page: 1, perPage: 100) { items { alias flags { zeroWidth } emote { id } } } }";
  const lookup = (key: string, i: number) => {
    const { platform, slug: id } = parseChannelKey(key);
    return `u${i}: userByConnection(platform: ${platform === "twitch" ? "TWITCH" : "KICK"}, platformId: "${id}") { ${fields} }`;
  };
  const query = `{ users { ${ids.map(lookup).join(" ")} } }`;
  const data = ids.length ? await gql<{ users?: Record<string, unknown> }>(V4_GQL, query) : null;

  const users = ids.map((id, i) => [id, UserSchema.safeParse(data?.users?.[`u${i}`]).data ?? null] as const);
  const needPaints = new Set<string>();
  const needBadges = new Set<string>();
  for (const [, user] of users) {
    const paintId = user?.style?.activePaintId;
    const badgeId = user?.style?.activeBadgeId;
    if (paintId && !paints.has(paintId)) needPaints.add(paintId);
    if (badgeId && !badges.has(badgeId)) needBadges.add(badgeId);
  }
  await loadDefinitions([...needPaints], [...needBadges]);

  const result = new Map<string, SevenTvCosmetics | null>();
  for (const [id, user] of users) {
    const paint = user?.style?.activePaintId ? (paints.get(user.style.activePaintId) ?? null) : null;
    const badge = user?.style?.activeBadgeId ? (badges.get(user.style.activeBadgeId) ?? null) : null;
    const personal: Emote[] = (user?.personalEmoteSet?.emotes?.items ?? [])
      .filter((item) => !/\s/.test(item.alias))
      .map((item) => {
        const base = `https://${CDN_HOST}/emote/${item.emote.id}`;
        return {
          name: item.alias,
          url: `${base}/1x.webp`,
          previewUrl: `${base}/4x.webp`,
          source: "7tv-personal" as const,
          zeroWidth: item.flags?.zeroWidth ?? false,
          kickId: null,
          locked: false,
        };
      });
    result.set(id, paint || badge || personal.length ? { paint, badge, personal } : null);
  }
  return result;
}

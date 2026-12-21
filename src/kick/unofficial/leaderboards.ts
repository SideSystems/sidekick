/**
 * UNDOCUMENTED: kick.com/api/v2/channels/{slug}/leaderboards — the channel's
 * top sub gifters, and web.kick.com/api/v1/kicks/{channel id}/leaderboard —
 * its top KICKs gifters, as the bar above Kick's chat shows them. Public.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

export interface Gifter {
  userId: number;
  username: string;
  quantity: number;
}

export interface GiftLeaderboards {
  week: Gifter[];
  month: Gifter[];
  allTime: Gifter[];
  /** Which boards the streamer shows (Kick's chat settings). */
  enabled: { week: boolean; month: boolean; allTime: boolean };
}

const GifterSchema = z.object({ user_id: z.number(), username: z.string(), quantity: z.number() });
const ListSchema = z.array(GifterSchema).nullish().catch(null);

const Schema = z.object({
  gifts: ListSchema,
  gifts_week: ListSchema,
  gifts_month: ListSchema,
  gifts_enabled: z.boolean().nullish(),
  gifts_week_enabled: z.boolean().nullish(),
  gifts_month_enabled: z.boolean().nullish(),
});

const KicksSchema = z.object({
  data: z.object({
    kicks_gifts_lifetime: ListSchema,
    kicks_gifts_week: ListSchema,
    kicks_gifts_month: ListSchema,
    kicks_gifts_lifetime_enabled: z.boolean().nullish(),
    kicks_gifts_week_enabled: z.boolean().nullish(),
    kicks_gifts_month_enabled: z.boolean().nullish(),
  }),
});

const toGifters = (list: z.infer<typeof ListSchema>): Gifter[] =>
  (list ?? []).map((g) => ({ userId: g.user_id, username: g.username, quantity: g.quantity })).sort((a, b) => b.quantity - a.quantity);

export async function getGiftLeaderboards(slug: string): Promise<GiftLeaderboards> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "web", method: "GET", path: `/api/v2/channels/${slug}/leaderboards`, query: [], body: null, auth: "auto" },
  });
  const parsed = Schema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Leaderboards returned an unexpected shape"));
  const d = parsed.data;
  return {
    week: toGifters(d.gifts_week),
    month: toGifters(d.gifts_month),
    allTime: toGifters(d.gifts),
    enabled: { week: d.gifts_week_enabled ?? true, month: d.gifts_month_enabled ?? true, allTime: d.gifts_enabled ?? true },
  };
}

export function parseKicksLeaderboards(raw: unknown): GiftLeaderboards {
  const parsed = KicksSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Leaderboards returned an unexpected shape"));
  const d = parsed.data.data;
  return {
    week: toGifters(d.kicks_gifts_week),
    month: toGifters(d.kicks_gifts_month),
    allTime: toGifters(d.kicks_gifts_lifetime),
    enabled: {
      week: d.kicks_gifts_week_enabled ?? true,
      month: d.kicks_gifts_month_enabled ?? true,
      allTime: d.kicks_gifts_lifetime_enabled ?? true,
    },
  };
}

/** The top KICKs gifters, the same boards as the sub gifters'. */
export async function getKicksLeaderboards(channelId: number): Promise<GiftLeaderboards> {
  const raw = await call<unknown>("kick_request", {
    request: { api: "webapp", method: "GET", path: `/api/v1/kicks/${channelId}/leaderboard`, query: [], body: null, auth: "auto" },
  });
  return parseKicksLeaderboards(raw);
}

/**
 * UNDOCUMENTED: web.kick.com/api/v1/analytics/leaderboard/channels — the channels that got the most gifted subs in one clock hour (UTC),
 * kick.com's "#2 in gifted subs this hour". Public.
 */
const HourlySchema = z.object({
  data: z.object({
    leaderboards: z.array(z.object({ values: z.array(z.object({ channel_id: z.coerce.number(), rank: z.number(), count: z.number() })) })),
  }),
});

/** How deep the hourly top goes: past this a channel shows no rank. */
export const HOURLY_GIFT_TOP = 10;

/** The start of the UTC hour `hoursAgo` hours back, as Kick takes it: "2026-12-14T15:00:00Z". */
export function utcHourStart(now: Date, hoursAgo = 0): string {
  const hour = new Date(now.getTime() - hoursAgo * 3_600_000);
  hour.setUTCMinutes(0, 0, 0);
  return hour.toISOString().replace(".000Z", "Z");
}

/** Channel id to its rank and gifted subs in the hour starting at `startTime`. */
export async function getHourlyGiftedTop(startTime: string): Promise<Map<number, { rank: number; count: number }>> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "webapp",
      method: "GET",
      path: "/api/v1/analytics/leaderboard/channels",
      query: [
        ["type", "gifted_subs"],
        ["interval", "hourly"],
        ["start_time", startTime],
        ["limit", String(HOURLY_GIFT_TOP)],
      ],
      body: null,
      auth: "auto",
    },
  });
  const parsed = HourlySchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Leaderboards returned an unexpected shape"));
  return new Map(parsed.data.data.leaderboards.flatMap((b) => b.values).map((v) => [v.channel_id, { rank: v.rank, count: v.count }]));
}

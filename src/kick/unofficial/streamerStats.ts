/**
 * UNDOCUMENTED, broadcaster only (website session; found in kick.com's JS):
 * - kick.com/api/internal/v1/channels/{slug}/stats?start=YYYY-MM-DD&end=YYYY-MM-DD — new subs, renewals and gifted subs per day.
 *   It also has `total_revenue`, left out here: its unit (dollars or cents) isn't known yet.
 * - kick.com/api/v2/channels/{slug}/subscribers/last — active and cancelled subs, and who subscribed last.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

export interface SubDay {
  day: string;
  subs: number;
  renewals: number;
  gifts: number;
}

export interface SubStats {
  days: SubDay[];
  subs: number;
  renewals: number;
  gifts: number;
}

const DaySchema = z.object({
  day: z.string(),
  total_subscriptions: z.number().nullish(),
  total_renewals: z.number().nullish(),
  total_gifts: z.number().nullish(),
});

const StatsSchema = z.object({
  data: z.object({
    stats: z.object({
      days: z.array(DaySchema).nullish(),
      total_subscriptions: z.number().nullish(),
      total_renewals: z.number().nullish(),
      total_gifts: z.number().nullish(),
    }),
  }),
});

const get = (path: string, query: [string, string][]) =>
  call<unknown>("kick_request", { request: { api: "web", method: "GET", path, query, body: null, auth: "user" } });

/** The local calendar day `daysAgo` days back, as Kick takes it: "2026-12-14". */
export function dayOf(now: Date, daysAgo = 0): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function parseSubStats(raw: unknown): SubStats {
  const parsed = StatsSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Channel stats returned an unexpected shape"));
  const s = parsed.data.data.stats;
  return {
    days: (s.days ?? []).map((d) => ({
      day: d.day,
      subs: d.total_subscriptions ?? 0,
      renewals: d.total_renewals ?? 0,
      gifts: d.total_gifts ?? 0,
    })),
    subs: s.total_subscriptions ?? 0,
    renewals: s.total_renewals ?? 0,
    gifts: s.total_gifts ?? 0,
  };
}

export async function getSubStats(slug: string, start: string, end: string): Promise<SubStats> {
  return parseSubStats(
    await get(`/api/internal/v1/channels/${slug}/stats`, [
      ["start", start],
      ["end", end],
    ]),
  );
}

const CountsSchema = z.object({
  active_subs: z.number().nullish(),
  canceled_subs: z.number().nullish(),
  last_subscriber: z.string().nullish(),
});

export async function getSubCounts(slug: string): Promise<{ active: number; cancelled: number; last: string | null }> {
  const parsed = CountsSchema.safeParse(await get(`/api/v2/channels/${slug}/subscribers/last`, []));
  if (!parsed.success) throw new KickError("invalid_response", t("Channel stats returned an unexpected shape"));
  return { active: parsed.data.active_subs ?? 0, cancelled: parsed.data.canceled_subs ?? 0, last: parsed.data.last_subscriber || null };
}

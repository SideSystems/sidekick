import type { WrapChannel, WrapData, WrapEmote } from "./wrappedData";

export type WrapFilter = "all" | "kick" | "twitch";

export type CollectorType = "guardian" | "rookie-hunter" | "kick-patriot" | "double-agent" | "sub-collector" | "explorer";

export interface WrapStats {
  total: number;
  kick: number;
  twitch: number;
  /** Follows with a known start, oldest first. */
  oldest: WrapChannel[];
  /** Kick channels with a sub, longest first. */
  subs: WrapChannel[];
  /** New follows in each month of `year` up to `month` (0-based), so the list is `month + 1` long. */
  months: number[];
  newThisYear: number;
  /** Mean follow age in years, of the follows with a known start. */
  avgYears: number;
  type: CollectorType;
  emotes: WrapEmote[];
}

const YEAR_MS = 365.25 * 24 * 60 * 60_000;

export function collectorType(s: Pick<WrapStats, "total" | "kick" | "twitch" | "subs" | "newThisYear" | "avgYears">): CollectorType {
  const subMonths = s.subs.reduce((sum, c) => sum + c.subMonths, 0);
  if (s.subs.length >= 3 && s.avgYears >= 2) return "guardian";
  if (s.total > 0 && s.newThisYear / s.total >= 0.4) return "rookie-hunter";
  if (subMonths >= 12) return "sub-collector";
  if (s.kick > 0 && s.twitch > 0 && Math.min(s.kick, s.twitch) / s.total >= 0.3) return "double-agent";
  if (s.total > 0 && s.kick / s.total >= 0.85) return "kick-patriot";
  return "explorer";
}

export function summarize(data: WrapData, filter: WrapFilter, now = new Date()): WrapStats {
  const all = data.channels;
  const channels = filter === "all" ? all : all.filter((c) => c.platform === filter);
  const year = now.getFullYear();
  const month = now.getMonth();
  const months = Array.from({ length: month + 1 }, () => 0);
  for (const c of channels) {
    if (c.since === null) continue;
    const d = new Date(c.since);
    if (d.getFullYear() === year) months[d.getMonth()] = (months[d.getMonth()] ?? 0) + 1;
  }
  const dated = channels.filter((c) => c.since !== null).sort((a, b) => a.since! - b.since!);
  const avgYears = dated.length ? dated.reduce((sum, c) => sum + (now.getTime() - c.since!) / YEAR_MS, 0) / dated.length : 0;
  const base = {
    total: channels.length,
    kick: channels.filter((c) => c.platform === "kick").length,
    twitch: channels.filter((c) => c.platform === "twitch").length,
    oldest: dated,
    subs: channels.filter((c) => c.subMonths > 0).sort((a, b) => b.subMonths - a.subMonths),
    months,
    newThisYear: months.reduce((a, b) => a + b, 0),
    avgYears,
    emotes: data.emotes,
  };
  return { ...base, type: collectorType(base) };
}

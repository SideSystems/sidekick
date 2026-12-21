import { create } from "zustand";
import { call } from "@/lib/ipc";

/**
 * Kick's and Twitch's own status pages, read every few minutes. When either reports trouble the top bar says so, so a broken
 * stream or chat reads as the platform's fault and not SideKick's.
 */
export type ServicePlatform = "kick" | "twitch";

export interface ServiceIssue {
  level: "degraded" | "outage";
  /** The incident's headline, or the page's own summary. */
  message: string;
  /** When the incident was posted (ms), if the page says. */
  since: number | null;
}

export const STATUS_PAGES: Record<ServicePlatform, string> = {
  kick: "https://status.kick.com/",
  twitch: "https://status.twitch.com/",
};

const POLL_MS = 5 * 60_000;

/** An open Kick incident untouched for this long counts as forgotten. */
const KICK_STALE_MS = 12 * 3_600_000;

/** status.kick.com (Datadog): components carry `operational` | `degraded` | `…outage` | `maintenance`. */
export function parseKickStatus(json: string, now = Date.now()): ServiceIssue | null {
  const page = JSON.parse(json) as {
    components?: { status?: string }[];
    incidents?: { title?: string; resolved?: boolean; publishedDate?: string; lastModifiedAt?: string }[];
  };
  const bad = (page.components ?? []).map((c) => c.status ?? "operational").filter((s) => s !== "operational");
  if (bad.length === 0) return null;
  // Kick leaves incidents open for days with no update (seen 2026-11-28 and 2026-12-01), and those keep the component
  // "degraded". Only an incident touched in the last 12 hours counts; a degraded component without one reads as fine.
  const open = (page.incidents ?? [])
    .filter((i) => !i.resolved && i.title && now - Date.parse(i.lastModifiedAt ?? i.publishedDate ?? "") < KICK_STALE_MS)
    .sort((a, b) => (b.publishedDate ?? "").localeCompare(a.publishedDate ?? ""));
  const top = open[0];
  if (!top) return null;
  return {
    level: bad.some((s) => s.includes("outage")) ? "outage" : "degraded",
    message: top.title!,
    since: top.publishedDate ? Date.parse(top.publishedDate) : null,
  };
}

/** status.twitch.com (Atlassian Statuspage): `status.indicator` is `none` | `minor` | `major` | `critical` | `maintenance`. */
export function parseTwitchStatus(json: string): ServiceIssue | null {
  const page = JSON.parse(json) as {
    status?: { indicator?: string; description?: string };
    incidents?: { name?: string; started_at?: string; created_at?: string }[];
  };
  const indicator = page.status?.indicator ?? "none";
  if (indicator === "none") return null;
  const incident = page.incidents?.[0];
  const started = incident?.started_at ?? incident?.created_at;
  return {
    level: indicator === "major" || indicator === "critical" ? "outage" : "degraded",
    message: incident?.name ?? page.status?.description ?? "Twitch reports problems.",
    since: started ? Date.parse(started) : null,
  };
}

const PARSERS: Record<ServicePlatform, (json: string) => ServiceIssue | null> = { kick: parseKickStatus, twitch: parseTwitchStatus };

export const useServiceStatus = create<Record<ServicePlatform, ServiceIssue | null>>(() => ({ kick: null, twitch: null }));

async function check(platform: ServicePlatform): Promise<void> {
  try {
    useServiceStatus.setState({ [platform]: PARSERS[platform](await call<string>("service_status", { platform })) });
  } catch {
    // An unreachable status page says nothing about the platform: keep the last answer.
  }
}

/** Polls both pages until the returned function is called. */
export function startServiceStatus(): () => void {
  const poll = () => {
    void check("kick");
    void check("twitch");
  };
  poll();
  const timer = setInterval(poll, POLL_MS);
  return () => clearInterval(timer);
}

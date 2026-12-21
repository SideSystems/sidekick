/**
 * UNDOCUMENTED: Kick's unban requests on web.kick.com/api/v1/channels/{channel id}/unban-requests (website session, found in kick.com's JS):
 * - GET ?statuses=pending(&cursor=): the open ones, for the broadcaster and the channel's moderators;
 * - PATCH …/{request id} {"status": "approved" | "rejected"}: unban the viewer, or say no;
 * - GET …/me: whether the signed-in (banned) viewer may ask, or already has;
 * - POST {"reason"}: ask to be unbanned (1 to 1000 characters).
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { kickAvatar } from "./modTools";
import { t } from "@/i18n";

export interface UnbanRequest {
  id: string;
  userId: number | null;
  username: string;
  avatarUrl: string | null;
  /** What the viewer wrote. */
  reason: string;
  at: number;
  bannedBy: string | null;
  bannedAt: number | null;
}

const RequestSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  user: z.object({ id: z.number().nullish(), username: z.string(), profile_picture: z.string().nullish() }),
  reason: z.string().nullish(),
  created_at: z.string(),
  banned_by: z.object({ username: z.string().nullish() }).nullish(),
  ban: z.object({ created_at: z.string().nullish() }).nullish(),
});

const ListSchema = z.object({
  data: z.object({
    // One request Kick sends in a shape this app doesn't know is left out, not the whole list.
    requests: z.array(z.unknown()).nullish(),
    total_open: z.number().nullish(),
    next_cursor: z.string().nullish(),
  }),
});

const dateOf = (value: string | null | undefined): number | null => {
  const at = value ? Date.parse(value) : NaN;
  return Number.isNaN(at) ? null : at;
};

export function toUnbanRequest(raw: unknown): UnbanRequest | null {
  const parsed = RequestSchema.safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id,
    userId: r.user.id ?? null,
    username: r.user.username,
    avatarUrl: kickAvatar(r.user.profile_picture),
    reason: r.reason ?? "",
    at: dateOf(r.created_at) ?? 0,
    bannedBy: r.banned_by?.username ?? null,
    bannedAt: dateOf(r.ban?.created_at),
  };
}

const webapp = (method: "GET" | "POST" | "PATCH", path: string, query: [string, string][], body: unknown) =>
  call<unknown>("kick_request", { request: { api: "webapp", method, path, query, body, auth: "user" } });

/** The open unban requests, oldest first. Kick pages them; the dashboard shows the first page and the total. */
export async function listUnbanRequests(channelId: number): Promise<{ requests: UnbanRequest[]; open: number }> {
  const raw = await webapp("GET", `/api/v1/channels/${channelId}/unban-requests`, [["statuses", "pending"]], null);
  const parsed = ListSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("Unban requests returned an unexpected shape"));
  const requests = (parsed.data.data.requests ?? []).flatMap((r) => toUnbanRequest(r) ?? []).sort((a, b) => a.at - b.at);
  return { requests, open: parsed.data.data.total_open ?? requests.length };
}

export async function resolveUnbanRequest(channelId: number, requestId: string, status: "approved" | "rejected"): Promise<void> {
  await webapp("PATCH", `/api/v1/channels/${channelId}/unban-requests/${encodeURIComponent(requestId)}`, [], { status });
}

/** Kick's word on whether this viewer may ask: "ELIGIBLE", "PENDING" (asked already), or a reason they can't (yet). */
export async function getMyUnbanEligibility(channelId: number): Promise<string | null> {
  const raw = await webapp("GET", `/api/v1/channels/${channelId}/unban-requests/me`, [], null);
  const eligibility = (raw as { data?: { eligibility?: unknown } } | null)?.data?.eligibility;
  return typeof eligibility === "string" ? eligibility : null;
}

export const UNBAN_REASON_MAX = 1000;

export async function sendUnbanRequest(channelId: number, reason: string): Promise<void> {
  await webapp("POST", `/api/v1/channels/${channelId}/unban-requests`, [], { reason: reason.trim() });
}

/**
 * UNDOCUMENTED: kick.com/api/v2/silenced-users — the accounts the signed-in user muted (website session).
 * The list belongs to the account, not to a channel, and kick.com's own chat hides their messages.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

export interface MutedUser {
  id: number;
  username: string;
}

const ResponseSchema = z.object({ data: z.array(z.object({ id: z.number(), username: z.string() })) });

export function parseSilencedUsers(raw: unknown): MutedUser[] {
  const parsed = ResponseSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("The muted users list returned an unexpected shape"));
  return parsed.data.data;
}

const send = (method: "GET" | "POST" | "DELETE", path: string, body: unknown = null) =>
  call<unknown>("kick_request", { request: { api: "web", method, path, query: [], body, auth: "user" } });

export async function getMutedUsers(): Promise<MutedUser[]> {
  return parseSilencedUsers(await send("GET", "/api/v2/silenced-users"));
}

export async function muteUser(userId: number): Promise<void> {
  await send("POST", "/api/v2/silenced-users", { user_id: userId });
}

export async function unmuteUser(userId: number): Promise<void> {
  await send("DELETE", `/api/v2/silenced-users/${userId}`);
}

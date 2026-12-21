import { z } from "zod";
import { official } from "./request";

// Success is all we need; the response shape differs between doc revisions.
const ResponseSchema = z.unknown();

/** Kick's longest timeout, in minutes (7 days). */
export const MAX_TIMEOUT_MINUTES = 10_080;

/** Needs the `moderation:ban` scope: Kick answers 403 to a token issued without it. */
export async function banUser(broadcasterUserId: number, userId: number, reason?: string): Promise<void> {
  await official("/public/v1/moderation/bans", ResponseSchema, {
    method: "POST",
    auth: "user",
    body: { broadcaster_user_id: broadcasterUserId, user_id: userId, ...(reason ? { reason } : {}) },
  });
}

/** A ban that ends by itself after `minutes` (1 to {@link MAX_TIMEOUT_MINUTES}). */
export async function timeoutUser(broadcasterUserId: number, userId: number, minutes: number, reason?: string): Promise<void> {
  const duration = Math.min(MAX_TIMEOUT_MINUTES, Math.max(1, Math.round(minutes)));
  await official("/public/v1/moderation/bans", ResponseSchema, {
    method: "POST",
    auth: "user",
    body: { broadcaster_user_id: broadcasterUserId, user_id: userId, duration, ...(reason ? { reason } : {}) },
  });
}

/** Lifts a ban or a timeout. */
export async function unbanUser(broadcasterUserId: number, userId: number): Promise<void> {
  await official("/public/v1/moderation/bans", ResponseSchema, {
    method: "DELETE",
    auth: "user",
    body: { broadcaster_user_id: broadcasterUserId, user_id: userId },
  });
}

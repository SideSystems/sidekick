/**
 * UNDOCUMENTED: Kick's virtual currency on web.kick.com/api/v1/kicks (website session): the viewer's balance, the
 * gift catalog and sending a gift to a channel. A gift spends real money, so sending is one explicit call with an
 * idempotency key: repeating the same attempt can't charge twice.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError, toKickError } from "@/kick/errors";
import { kicksGiftAsset } from "@/kick/kicksAssets";
import { t } from "@/i18n";

export interface KicksGift {
  id: string;
  name: string;
  /** Price in KICKs. */
  amount: number;
  /** How long the message that goes with the gift may be; 0 means none. */
  messageLimit: number;
  imageUrl: string;
  color: string;
}

const BalanceSchema = z.object({ data: z.object({ balance: z.object({ available: z.number() }) }) });
const GiftsSchema = z.object({
  data: z.array(z.object({ gift_id: z.string(), name: z.string(), amount: z.number(), character_limit: z.number().nullish() })),
});

const send = (method: "GET" | "POST", path: string, body: unknown = null) =>
  call<unknown>("kick_request", { request: { api: "webapp", method, path, query: [], body, auth: "user" } });

export function parseBalance(raw: unknown): number {
  const parsed = BalanceSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("The Kicks balance returned an unexpected shape"));
  return parsed.data.data.balance.available;
}

/** Gifts that have a picture, cheapest first (the website hides the others too). */
export function parseGifts(raw: unknown): KicksGift[] {
  const parsed = GiftsSchema.safeParse(raw);
  if (!parsed.success) throw new KickError("invalid_response", t("The Kicks gifts returned an unexpected shape"));
  return parsed.data.data
    .flatMap((gift) => {
      const asset = kicksGiftAsset(gift.gift_id);
      return asset
        ? [
            {
              id: gift.gift_id,
              name: gift.name,
              amount: gift.amount,
              messageLimit: gift.character_limit ?? 0,
              imageUrl: asset.staticUrl,
              color: asset.color,
            },
          ]
        : [];
    })
    .sort((a, b) => a.amount - b.amount);
}

export async function getKicksBalance(): Promise<number> {
  return parseBalance(await send("GET", "/api/v1/kicks/balance"));
}

export async function getKicksGifts(): Promise<KicksGift[]> {
  return parseGifts(await send("GET", "/api/v1/kicks/gifts"));
}

/** Sends a gift to a channel and returns the new balance when Kick says it (null: ask again). */
export async function sendKicksGift(channelId: number, giftId: string, message: string, idempotencyKey: string): Promise<number | null> {
  const body = { gift_id: giftId, idempotency_key: idempotencyKey, ...(message ? { message } : {}) };
  const raw = await send("POST", `/api/v1/kicks/${channelId}/gift`, body);
  const parsed = BalanceSchema.safeParse(raw);
  return parsed.success ? parsed.data.data.balance.available : null;
}

/** Why Kick refused a gift, in words (its own error types). */
export function giftRefusal(error: unknown): string {
  const detail = toKickError(error).detail ?? "";
  if (/INSUFFICIENT|NOT ENOUGH/i.test(detail)) return t("Not enough KICKs for this gift.");
  if (/OWN_CHANNEL/i.test(detail)) return t("You can't send a gift to your own channel.");
  if (/NOT_MONETIZED/i.test(detail)) return t("This channel can't receive Kicks.");
  if (/BANNED/i.test(detail)) return t("This channel can't receive gifts right now.");
  if (/MESSAGE_SIZE/i.test(detail)) return t("The message is too long for this gift.");
  return t("Kick refused the gift.");
}

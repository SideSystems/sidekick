// Signed tokens for the shop page: who signed in, and what the sign-in is for. Nothing is stored. Tested in server/test/shop.js.

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { HttpError } from "./_partners.js";
import { kickUser } from "./_supporters.js";

const PREFIX = "sk1";

function macOf(body) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(500);
  return createHmac("sha256", secret).update(`${PREFIX}.${body}`).digest();
}

/** `payload.kind` says what the token is for; `readToken` refuses it for anything else. */
export function signToken(payload, ttlMs) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttlMs })).toString("base64url");
  return `${PREFIX}.${body}.${macOf(body).toString("base64url")}`;
}

export function readToken(token, kind) {
  const [prefix, body, mac, ...rest] = typeof token === "string" ? token.split(".") : [];
  if (prefix !== PREFIX || !body || !mac || rest.length > 0) throw new HttpError(401);
  const given = Buffer.from(mac, "base64url");
  const right = macOf(body);
  if (given.length !== right.length || !timingSafeEqual(given, right)) throw new HttpError(401);
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  if (payload.kind !== kind || payload.exp < Date.now()) throw new HttpError(401);
  return payload;
}

export const randomToken = () => randomBytes(32).toString("base64url");
export const sha256 = (text) => createHash("sha256").update(text).digest("base64url");

/** Who calls: signed in on the shop page, or in the app with their Kick token. */
export async function shopUser(req) {
  const token = (req.headers.authorization ?? "").replace(/^Bearer /, "");
  if (!token.startsWith(`${PREFIX}.`)) return kickUser(req);
  const { kickUserId, name } = readToken(token, "session");
  return { kickUserId, name };
}

/** Crockford's base32, the alphabet ULIDs use (no I, L, O, U). */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * A ULID: 10 characters of millisecond time, then 16 random ones. Kick's
 * channel point redemptions want one as their transaction id and refuse a
 * UUID ("Invalid request").
 */
export function ulid(now: number = Date.now()): string {
  let time = "";
  for (let rest = now, i = 0; i < 10; i += 1) {
    time = ALPHABET[rest % 32] + time;
    rest = Math.floor(rest / 32);
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let random = "";
  for (const byte of bytes) random += ALPHABET[byte % 32];
  return time + random;
}

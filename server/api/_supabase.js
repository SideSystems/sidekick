// Requests to our Supabase project. The key stays in the server's environment.

import { HttpError } from "./_partners.js";

/** A value that must be unique and is taken throws 409, any other failure 502. */
export async function supabaseFetch(path, init = {}) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new HttpError(500);
  const response = await fetch(`${url}/${path}`, {
    ...init,
    headers: {
      apikey: key,
      // sb_secret_ keys are not JWTs and go in `apikey` only; the legacy service_role key is a JWT and needs Bearer too.
      ...(key.startsWith("eyJ") && { Authorization: `Bearer ${key}` }),
      ...init.headers,
    },
  });
  if (!response.ok) throw Object.assign(new HttpError(response.status === 409 ? 409 : 502), { databaseStatus: response.status });
  return response;
}

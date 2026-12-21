// Anonymous install counter for SideKick: one row per random install id, in a Supabase table.
//
// POST JSON { id, version }. Stores the id, the version and when it was last seen. Nothing else:
// no IP, no account, no user agent. The Supabase service key lives only here (env vars).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).end();
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return res.status(500).end();

  const input = typeof req.body === "string" ? safeParse(req.body) : (req.body ?? {});
  if (!UUID.test(input.id ?? "") || !VERSION.test(input.version ?? "")) return res.status(400).end();

  const response = await fetch(`${url}/rest/v1/sidekick_installs?on_conflict=id`, {
    method: "POST",
    headers: {
      apikey: key,
      // sb_secret_ keys are not JWTs and go in `apikey` only; the legacy service_role key is a JWT and needs Bearer too.
      ...(key.startsWith("eyJ") && { Authorization: `Bearer ${key}` }),
      "Content-Type": "application/json",
      // Existing id: update version and last_seen only (first_seen is not sent, so it stays).
      Prefer: "resolution=merge-duplicates,return=minimal",
    },
    body: JSON.stringify({ id: input.id.toLowerCase(), version: input.version, last_seen: new Date().toISOString() }),
  });
  return res.status(response.ok ? 204 : 502).end();
}

function safeParse(text) {
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return {};
  }
}

// Token proxy for SideKick. The Kick client secret lives only here (env var), never in the app.
//
// POST form-encoded, same shape as Kick's token endpoint minus client_id / client_secret:
//   grant_type=authorization_code&code=...&code_verifier=...&redirect_uri=http://localhost:51735/callback
//   grant_type=refresh_token&refresh_token=...
//   grant_type=client_credentials
// The response is Kick's response, unchanged.

const TOKEN_URL = "https://id.kick.com/oauth/token";
const REDIRECT_URI = "http://localhost:51735/callback";

// Public app tokens are identical for everyone: keep one per warm instance instead of asking Kick every time.
let appToken = null;

function bad(res, status, message) {
  res.status(status).json({ error: "invalid_request", error_description: message });
}

async function forward(form) {
  const body = new URLSearchParams({
    ...form,
    client_id: process.env.KICK_CLIENT_ID,
    client_secret: process.env.KICK_CLIENT_SECRET,
  });
  return fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return bad(res, 405, "POST only");
  }
  if (!process.env.KICK_CLIENT_ID || !process.env.KICK_CLIENT_SECRET) {
    return bad(res, 500, "proxy is not configured");
  }

  const input = typeof req.body === "string" ? Object.fromEntries(new URLSearchParams(req.body)) : (req.body ?? {});
  const grant = input.grant_type;

  let form;
  if (grant === "authorization_code") {
    if (!input.code || !input.code_verifier) return bad(res, 400, "code and code_verifier are required");
    if (input.redirect_uri !== REDIRECT_URI) return bad(res, 400, "unexpected redirect_uri");
    form = { grant_type: grant, code: input.code, code_verifier: input.code_verifier, redirect_uri: REDIRECT_URI };
  } else if (grant === "refresh_token") {
    if (!input.refresh_token) return bad(res, 400, "refresh_token is required");
    form = { grant_type: grant, refresh_token: input.refresh_token };
  } else if (grant === "client_credentials") {
    if (appToken && appToken.expiresAt > Date.now() + 120_000) {
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json(appToken.body);
    }
    form = { grant_type: grant };
  } else {
    return bad(res, 400, "unsupported grant_type");
  }

  try {
    const upstream = await forward(form);
    const text = await upstream.text();
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Type", "application/json");
    if (grant === "client_credentials" && upstream.ok) {
      const body = JSON.parse(text);
      const lifetime = Number(body.expires_in) || 900;
      appToken = { body, expiresAt: Date.now() + lifetime * 1000 };
    }
    return res.status(upstream.status).send(text);
  } catch {
    return bad(res, 502, "Kick could not be reached");
  }
}

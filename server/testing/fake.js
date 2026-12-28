// Stands in for the network in tests: `answers` gets each request and returns what the other side would say.

process.env.SUPABASE_URL = "https://db.test";
process.env.SUPABASE_SECRET_KEY = "sb_secret_test";
process.env.TWITCH_CLIENT_ID = "sidekick-twitch";
process.env.KICK_CLIENT_ID = "sidekick-kick";
process.env.PARTNER_ADMIN_IDS = "1";

/** Runs `run` with fetch answered by `answers({ method, host, path, table, query, body, headers })`: a Response, or a value sent as JSON. */
export async function withFetch(answers, run) {
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    const body = typeof init.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init.body;
    const request = {
      method: init.method ?? "GET",
      host: url.host,
      path: url.pathname,
      table: url.host === "db.test" ? url.pathname.replace("/rest/v1/", "") : null,
      query: url.searchParams,
      headers: init.headers ?? {},
      body,
    };
    seen.push(request);
    let answer = await answers(request);
    // Unless a test says otherwise, Kick knows the token as one given to SideKick.
    if (answer === undefined && url.pathname === "/oauth/token/introspect") {
      answer = { data: { active: true, client_id: process.env.KICK_CLIENT_ID, token_type: "user", exp: Date.now() / 1000 + 3600 } };
    }
    if (answer === undefined) throw new Error(`unexpected request ${request.method} ${url}`);
    return answer instanceof Response ? answer : Response.json(answer);
  };
  try {
    return { result: await run(), seen };
  } finally {
    globalThis.fetch = real;
  }
}

/** Calls a Vercel handler and returns `{ status, body, headers }`. */
export async function callRoute(handler, { method = "GET", route, token = "a-long-enough-kick-token", body, headers = {}, query = {} }) {
  const out = { status: 0, body: undefined, headers: {} };
  const res = {
    setHeader: (name, value) => void (out.headers[name.toLowerCase()] = value),
    getHeader: (name) => out.headers[name.toLowerCase()],
    status(code) {
      out.status = code;
      return this;
    },
    json(value) {
      out.body = JSON.parse(JSON.stringify(value));
      return this;
    },
    send(value) {
      out.sent = value;
      return this;
    },
    end() {
      return this;
    },
  };
  const auth = token ? { authorization: `Bearer ${token}` } : {};
  await handler({ method, query: { route, ...query }, headers: { ...auth, ...headers }, body }, res);
  return out;
}

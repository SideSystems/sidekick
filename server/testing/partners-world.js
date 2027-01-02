// A made-up Kick and database behind the partners' routes, for the tests and for dashboard-server.js.

// Kick users by id: 42 is the partner, 7 their editor, 9 a stranger, 1 the admin. A token is `token-of-user-<id>-`.
const KICK = {
  1: "admin",
  7: "nightowl",
  9: "stranger",
  42: "Rivercat",
  11: "mossy",
  12: "pixelfox",
  13: "lumen",
  14: "juniper",
  15: "tomato_jam",
};
const user = (id) => ({ user_id: Number(id), name: KICK[id], profile_picture: `https://img.test/${id}.webp` });
const channel = (id) => ({ broadcaster_user_id: Number(id), slug: KICK[id].toLowerCase().replace("_", "-") });

/** The database. `broken` is set by a test to fail a request to it. */
export const db = { partners: [], editors: [], broken: () => undefined };

export function resetDb() {
  db.partners = [
    {
      kick_user_id: 42,
      slug: "rivercat",
      name: "Rivercat",
      avatar_url: null,
      status: "approved",
      discord_id: null,
      layout: null,
      layout_at: null,
      layout_by: null,
    },
  ];
  db.editors = [{ partner_id: 42, editor_id: 7, name: "nightowl", slug: "nightowl", avatar_url: null }];
  db.broken = () => undefined;
}

/** The rows a PostgREST query picks; understands the `eq.`, `is.null` and `in.` the server uses. */
function pick(rows, query) {
  return rows.filter((row) =>
    [...query].every(([name, value]) => {
      if (["select", "on_conflict", "order"].includes(name)) return true;
      if (value === "is.null") return row[name] === null;
      if (value.startsWith("in.(")) return value.slice(4, -1).split(",").includes(String(row[name]));
      if (value.startsWith("eq.")) return String(row[name]) === value.slice(3);
      throw new Error(`unexpected filter ${name}=${value}`);
    }),
  );
}

/** Kick and the database, for `withFetch`. */
export function world({ host, path, table, query, method, body, headers }) {
  if (host === "api.kick.com") {
    const own = /token-of-user-(\d+)-/.exec(headers.Authorization)?.[1];
    if (path.endsWith("/users")) return { data: (query.has("id") ? query.getAll("id") : [own]).filter((id) => KICK[id]).map(user) };
    if (query.has("slug"))
      return {
        data: Object.keys(KICK)
          .map(channel)
          .filter((c) => query.getAll("slug").includes(c.slug)),
      };
    return {
      data: query
        .getAll("broadcaster_user_id")
        .filter((id) => KICK[id])
        .map(channel),
    };
  }
  if (path === "/oauth/token") return { access_token: "app", expires_in: 3600 };
  if (host !== "db.test") return undefined;
  const failure = db.broken({ table, query, method });
  if (failure) return failure;
  if (table === "sidekick_partners") {
    const rows = pick(db.partners, query);
    if (method === "PATCH") for (const row of rows) Object.assign(row, body);
    return rows;
  }
  const rows = pick(db.editors, query);
  if (method === "DELETE") {
    db.editors = db.editors.filter((e) => !rows.includes(e));
    return new Response(null, { status: 204 });
  }
  if (method === "POST") {
    db.editors = [...db.editors.filter((e) => e.partner_id !== body.partner_id || e.editor_id !== body.editor_id), body];
    return new Response(null, { status: 201 });
  }
  return rows.map((e) => ({ ...e, sidekick_partners: db.partners.find((p) => p.kick_user_id === e.partner_id) }));
}

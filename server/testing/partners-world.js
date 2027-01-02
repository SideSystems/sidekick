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

/** The database. `broken` is set by a test to fail a request to it, `most` to the rows it gives at once. */
export const db = { partners: [], editors: [], media: [], files: {}, most: 1000, broken: () => undefined };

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
  db.media = [];
  /** The bucket: base64 by name. */
  db.files = {};
  db.most = 1000;
  db.broken = () => undefined;
}

/** The rows a PostgREST query picks; understands the `eq.`, `is.null` and `in.` the server uses, and `offset`. */
function pick(rows, query) {
  const found = rows.filter((row) =>
    [...query].every(([name, value]) => {
      if (["select", "on_conflict", "order", "offset"].includes(name)) return true;
      if (value === "is.null") return row[name] === null;
      if (value.startsWith("in.(")) return value.slice(4, -1).split(",").includes(String(row[name]));
      if (value.startsWith("eq.")) return String(row[name]) === value.slice(3);
      throw new Error(`unexpected filter ${name}=${value}`);
    }),
  );
  const from = Number(query.get("offset") ?? 0);
  return found.slice(from, from + db.most);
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
  if (path.startsWith("/storage/")) {
    const id = path.split("/").at(-1);
    if (method === "POST") db.files[id] = Buffer.from(body).toString("base64");
    if (method === "DELETE") delete db.files[id];
    return method === "GET" ? new Response(Buffer.from(db.files[id], "base64")) : {};
  }
  if (table === "sidekick_partner_media") {
    if (method === "POST") {
      db.media.unshift({ created_at: new Date().toISOString(), ...body });
      return new Response(null, { status: 201 });
    }
    const found = pick(db.media, query);
    if (method === "DELETE") db.media = db.media.filter((m) => !found.includes(m));
    if (method === "PATCH") for (const row of found) Object.assign(row, body);
    return found.map((m) => ({ ...m, sidekick_partners: db.partners.find((p) => p.kick_user_id === m.partner_id) }));
  }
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

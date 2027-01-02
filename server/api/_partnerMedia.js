// The pictures partners bring for their blocks and backgrounds. Viewers get one only once an admin approves it. Served by
// server/api/partners/[route].js. Tested in server/test/partner-media.js.

import { requireEditor } from "./_dashboard.js";
import { keptIn, mediaType } from "./_media.js";
import { HttpError, isAdmin, readBody, requireAdmin, verifyKickToken } from "./_partners.js";
import { supabaseFetch } from "./_supabase.js";

const TABLE = "rest/v1/sidekick_partner_media";
/** What the app makes of each kind. The size in points is known only for PNG. */
const KINDS = {
  icon: { type: "png", maxBytes: 128 * 1024 },
  picture: { type: "jpg", maxBytes: 1024 * 1024 },
};
const MAX_ICON_SIDE = 256;
const MAX_OF_KIND = 20;
const bucket = keptIn("sidekick-partner-media");

const isPictureId = (id) => typeof id === "string" && /^[0-9a-f-]{36}\.(png|jpg)$/.test(id);

const read = async (query) => (await supabaseFetch(`${TABLE}?${query}`)).json();

/** Everything the partner brought, the newest first, with what was decided about it. */
export const mediaOf = (partnerId) => read(`partner_id=eq.${partnerId}&select=id,kind,status&order=created_at.desc`);

function readFile(kind, data) {
  const { type, maxBytes } = KINDS[kind];
  if (typeof data !== "string") throw new HttpError(400);
  if (data.length > Math.ceil(maxBytes / 3) * 4) throw new HttpError(400, { error: "too_large" });
  const bytes = Buffer.from(data, "base64");
  if (mediaType(bytes) !== type) throw new HttpError(400, { error: "bad_file" });
  // A small file can unpack into a picture that fills the memory.
  if (kind === "icon" && Math.max(bytes.readUInt32BE(16), bytes.readUInt32BE(20)) > MAX_ICON_SIDE)
    throw new HttpError(400, { error: "bad_file" });
  return { bytes, type };
}

export async function media(req) {
  const { partnerId, kind, data } = readBody(req);
  await requireEditor(req, partnerId);
  if (typeof kind !== "string" || !Object.hasOwn(KINDS, kind)) throw new HttpError(400);
  const file = readFile(kind, data);
  // Those turned down count too, until they are removed: nobody can flood the admins.
  if ((await mediaOf(partnerId)).filter((m) => m.kind === kind).length >= MAX_OF_KIND) throw new HttpError(409, { error: "too_many" });
  const id = await bucket.store(file);
  try {
    await supabaseFetch(TABLE, {
      method: "POST",
      headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ id, partner_id: partnerId, kind, status: "pending" }),
    });
  } catch (error) {
    await bucket.remove(id);
    throw error;
  }
  return { id, kind, status: "pending" };
}

/** The file comes through us, so the storage stays private and no other server learns who looked at a channel. */
export async function mediaFile(req, res) {
  const { id } = req.query;
  const [found] = isPictureId(id) ? await read(`id=eq.${id}&select=partner_id,status`) : [];
  if (found?.status === "approved") {
    // Short, so that one taken down is soon gone.
    res.setHeader("Cache-Control", "public, max-age=300, s-maxage=300");
  } else {
    if (found?.status !== "pending" || !req.headers.authorization) throw new HttpError(404);
    if (!isAdmin(await verifyKickToken(req))) await requireEditor(req, found.partner_id);
  }
  return { file: await bucket.load(id), type: id.endsWith(".png") ? "image/png" : "image/jpeg" };
}

export async function mediaRemove(req) {
  const { partnerId, id } = readBody(req);
  await requireEditor(req, partnerId);
  if (!isPictureId(id)) throw new HttpError(400);
  const response = await supabaseFetch(`${TABLE}?id=eq.${id}&partner_id=eq.${partnerId}`, {
    method: "DELETE",
    headers: { Prefer: "return=representation" },
  });
  if ((await response.json()).length > 0) await bucket.remove(id);
}

/** For the admins: what waits comes first, then what viewers see now. The database gives at most its first thousand. */
export async function mediaPending(req) {
  await requireAdmin(req);
  const columns = "id,kind,status,created_at,sidekick_partners(name)";
  const rows = await read(`status=in.(pending,approved)&select=${columns}&order=status.desc,created_at.desc`);
  return rows.map((m) => ({ id: m.id, kind: m.kind, status: m.status, createdAt: m.created_at, name: m.sidekick_partners.name }));
}

/** `rejected` also takes down one that viewers see. */
export async function mediaDecide(req) {
  await requireAdmin(req);
  const { id, status } = readBody(req);
  if (!isPictureId(id) || !["approved", "rejected"].includes(status)) throw new HttpError(400);
  const response = await supabaseFetch(`${TABLE}?id=eq.${id}&status=in.(pending,approved)`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ status, decided_at: new Date().toISOString() }),
  });
  if ((await response.json()).length === 0) throw new HttpError(404);
  if (status === "rejected") await bucket.remove(id);
}

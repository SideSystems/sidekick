// The files people bring themselves: checking them and keeping them in a private Supabase bucket.
// Tested in server/test/media.js.

import { randomUUID } from "node:crypto";
import { HttpError } from "./_partners.js";
import { supabaseFetch } from "./_supabase.js";

const BUCKET = "sidekick-backgrounds";
/** The app makes a loop of at most this size. */
const MAX_BYTES = 1024 * 1024;
export const MIME = { mp4: "video/mp4", webm: "video/webm", jpg: "image/jpeg", png: "image/png" };

/** An MP4 is a row of boxes that must end exactly with the file, so a cut one shows. */
function isWholeMp4(bytes) {
  let at = 0;
  let hasMovie = false;
  while (at < bytes.length) {
    if (bytes.length - at < 8) return false;
    const type = bytes.toString("latin1", at + 4, at + 8);
    let size = bytes.readUInt32BE(at);
    if (size === 0) size = bytes.length - at;
    if (size === 1 && bytes.length - at >= 16) size = Number(bytes.readBigUInt64BE(at + 8));
    if (size < 8 || (at === 0 && type !== "ftyp")) return false;
    hasMovie ||= type === "moov";
    at += size;
  }
  return hasMovie && at === bytes.length;
}

/** A PNG is a row of chunks from IHDR to IEND. One that moves (acTL) is refused: an admin would see only its beginning. */
function isWholePng(bytes) {
  if (bytes.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n") return false;
  let at = 8;
  while (at + 12 <= bytes.length) {
    const type = bytes.toString("latin1", at + 4, at + 8);
    if ((at === 8) !== (type === "IHDR") || type === "acTL") return false;
    at += 12 + bytes.readUInt32BE(at);
    if (type === "IEND") return at === bytes.length;
  }
  return false;
}

/** The type by the bytes, never by a name: `mp4`, `webm`, `jpg`, `png`, or null for anything else and for a broken file. */
export function mediaType(bytes) {
  if (isWholeMp4(bytes)) return "mp4";
  if (isWholePng(bytes)) return "png";
  const start = bytes.toString("latin1", 0, 64);
  if (start.startsWith("\x1a\x45\xdf\xa3") && start.includes("webm")) return "webm";
  if (start.startsWith("\xff\xd8\xff") && bytes.toString("latin1", bytes.length - 2) === "\xff\xd9") return "jpg";
  return null;
}

/** The background in an upload. Throws 400 with the reason. */
export function readMedia(data) {
  if (typeof data !== "string") throw new HttpError(400);
  if (data.length > Math.ceil(MAX_BYTES / 3) * 4) throw new HttpError(400, { error: "too_large" });
  const bytes = Buffer.from(data, "base64");
  const type = mediaType(bytes);
  if (!type || type === "png") throw new HttpError(400, { error: "bad_file" });
  return { bytes, type };
}

export const isMediaId = (id) => typeof id === "string" && /^[0-9a-f-]{36}\.(mp4|webm|jpg)$/.test(id);
export const mimeOf = (id) => MIME[id.split(".")[1]];

/** Keeping files in one bucket. */
export const keptIn = (bucket) => ({
  /** Returns the random name it is kept under. */
  async store({ bytes, type }) {
    const id = `${randomUUID()}.${type}`;
    await supabaseFetch(`storage/v1/object/${bucket}/${id}`, { method: "POST", body: bytes, headers: { "Content-Type": MIME[type] } });
    return id;
  },

  async load(id) {
    return Buffer.from(await (await supabaseFetch(`storage/v1/object/authenticated/${bucket}/${id}`)).arrayBuffer());
  },

  /** A file that stays behind does no harm: without its row nobody gets it. */
  async remove(id) {
    try {
      await supabaseFetch(`storage/v1/object/${bucket}/${id}`, { method: "DELETE" });
    } catch (error) {
      console.error("media", bucket, id, error?.message);
    }
  },
});

export const { store: storeMedia, load: loadMedia, remove: deleteMedia } = keptIn(BUCKET);

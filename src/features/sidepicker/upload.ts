import { invoke } from "@tauri-apps/api/core";
import { call } from "@/lib/ipc";
import { toKickError } from "@/kick/errors";
import { useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

export interface UploadResult {
  link: string;
  deleteUrl: string | null;
}

/** The uploader wants no more files for a while. */
export class UploadLimitError extends Error {
  constructor(readonly retryAfterSecs: number | undefined) {
    super(t("Too many uploads right now. Try again in a moment."));
  }
}

const MAX_BYTES = 50 * 1024 * 1024;

type Uploader = ReturnType<typeof uploader>;

/** The uploader as set now. Read once per upload: what is sent is prepared for it, and the setting may change meanwhile. */
function uploader() {
  const s = useSettings.getState();
  return {
    preset: s.uploaderPreset,
    customUrl: s.uploaderCustomUrl,
    customFormField: s.uploaderCustomField || "file",
    customAuthHeader: s.uploaderCustomHeader,
    customJsonPath: s.uploaderCustomJsonPath,
  };
}

/** Uploads the bytes and returns the share link. With an `id`, "upload-progress" events tell how far it is. */
async function upload(to: Uploader, bytes: Uint8Array, filename: string, mime: string, id = ""): Promise<string> {
  if (bytes.byteLength === 0) throw new Error(t("File is empty."));
  if (bytes.byteLength > MAX_BYTES) throw new Error(t("File is too large (max 50 MB)."));
  const meta = { ...to, filename, mime, id };
  try {
    const result = await invoke<UploadResult>("upload_media", bytes, {
      headers: { "x-upload-meta": encodeURIComponent(JSON.stringify(meta)) },
    });
    return result.link;
  } catch (error) {
    const e = toKickError(error);
    throw e.kind === "rate_limited" ? new UploadLimitError(e.retryAfterSecs) : e;
  }
}

/** Any picture the browser can decode, re-encoded. Nothing but the picture is kept. */
async function reencoded(image: Blob, type: string): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(image);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.95 })).arrayBuffer());
}

/** The file's bytes for kappalol.com or a custom uploader: as they are, but a JPEG for kappalol.com loses its metadata. */
async function originalBytes(to: Uploader, file: Blob, mime: string): Promise<Uint8Array> {
  // The link is public and a photo's JPEG often says where it was taken.
  if (to.preset === "kappalol" && mime === "image/jpeg") return reencoded(file, mime);
  if (file.size > MAX_BYTES) throw new Error(t("File is too large (max 50 MB)."));
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Uploads a pasted or dropped image/video file with the configured uploader.
 * Keeps the original bytes, but strips a JPEG's metadata for kappalol.com.
 */
export async function uploadMediaFile(file: File, id?: string): Promise<string> {
  const to = uploader();
  const mime = file.type || "image/png";
  return upload(to, await originalBytes(to, file, mime), file.name || "upload", mime, id);
}

/** Copies a Discord attachment picture to the configured uploader (its own links expire) and returns the share link. */
export async function reuploadDiscordImage(url: string): Promise<string> {
  const image = new Blob([await call<ArrayBuffer>("fetch_discord_image", { url })]);
  const to = uploader();
  const ext = /\.(png|jpe?g|webp|gif)(?:\?|$)/i.exec(url)?.[1]?.toLowerCase() ?? "png";
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
  return upload(to, await originalBytes(to, image, mime), `discord.${ext}`, mime);
}

/** Copies a ctrlv.cz picture to kappalol.com, whichever uploader is set, and returns the share link. */
export async function copyCtrlvPicture(link: string): Promise<string> {
  const image = await call<ArrayBuffer>("fetch_ctrlv_image", { path: new URL(link).pathname });
  const [ext, mime] = new Uint8Array(image)[0] === 0xff ? ["jpg", "image/jpeg"] : ["png", "image/png"];
  const to: Uploader = { ...uploader(), preset: "kappalol" };
  return upload(to, await originalBytes(to, new Blob([image]), mime), `picture.${ext}`, mime);
}

/** FNV-1a over the bytes: tells a picture that is still in the clipboard from a new one. */
function fingerprint(bytes: Uint8Array): string {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return `${bytes.length}:${hash}`;
}

let lastClipboard: { key: string; link: string } | null = null;

/** Uploads a picture from the clipboard; the same picture again (opening the dialog twice) gives its first link. */
export async function uploadClipboardImage(image: Blob): Promise<string> {
  const to = uploader();
  const mime = image.type || "image/png";
  const bytes = await originalBytes(to, image, mime);
  const key = JSON.stringify([to, fingerprint(bytes)]);
  if (lastClipboard?.key === key) return lastClipboard.link;
  const link = await upload(to, bytes, "clipboard", mime);
  lastClipboard = { key, link };
  return link;
}

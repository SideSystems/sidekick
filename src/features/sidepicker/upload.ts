import { invoke } from "@tauri-apps/api/core";
import { call } from "@/lib/ipc";
import { toKickError } from "@/kick/errors";
import { useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

export interface UploadResult {
  link: string;
  deleteUrl: string | null;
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

/** Uploads the bytes and returns the share link. */
async function upload(to: Uploader, bytes: Uint8Array, filename: string, mime: string): Promise<string> {
  if (bytes.byteLength === 0) throw new Error(t("File is empty."));
  if (bytes.byteLength > MAX_BYTES) throw new Error(t("File is too large (max 50 MB)."));
  const meta = { ...to, filename, mime };
  try {
    const result = await invoke<UploadResult>("upload_media", bytes, {
      headers: { "x-upload-meta": encodeURIComponent(JSON.stringify(meta)) },
    });
    return result.link;
  } catch (error) {
    throw toKickError(error);
  }
}

/** Any picture the browser can decode, re-encoded: as PNG (what ctrlv.cz takes) or another type. Nothing but the picture is kept. */
async function reencoded(image: Blob, type = "image/png"): Promise<Uint8Array> {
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
 * Keeps original GIF/WebP/video bytes on kappalol.com and custom uploaders; converts to PNG for ctrlv.cz
 * and strips a JPEG's metadata for kappalol.com.
 */
export async function uploadMediaFile(file: File | Blob, fallbackName = "upload"): Promise<string> {
  const to = uploader();
  const mime = file.type || "image/png";
  const name = "name" in file && file.name ? file.name : fallbackName;
  if (to.preset === "ctrlv") {
    if (mime.startsWith("video/")) {
      throw new Error(t("ctrlv.cz only supports images. Switch uploader to kappalol.com in Settings to upload videos."));
    }
    const png = mime === "image/png" ? new Uint8Array(await file.arrayBuffer()) : await reencoded(file);
    return upload(to, png, "image.png", "image/png");
  }
  return upload(to, await originalBytes(to, file, mime), name, mime);
}

/** Copies a Discord attachment picture to the configured uploader (its own links expire) and returns the share link. */
export async function reuploadDiscordImage(url: string): Promise<string> {
  const image = new Blob([await call<ArrayBuffer>("fetch_discord_image", { url })]);
  const to = uploader();
  if (to.preset === "ctrlv") {
    return upload(to, await reencoded(image), "discord.png", "image/png");
  }
  const ext = /\.(png|jpe?g|webp|gif)(?:\?|$)/i.exec(url)?.[1]?.toLowerCase() ?? "png";
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
  return upload(to, await originalBytes(to, image, mime), `discord.${ext}`, mime);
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
  const mime = to.preset === "ctrlv" ? "image/png" : image.type || "image/png";
  const bytes = to.preset === "ctrlv" ? await reencoded(image) : await originalBytes(to, image, mime);
  const key = JSON.stringify([to, fingerprint(bytes)]);
  if (lastClipboard?.key === key) return lastClipboard.link;
  const link = await upload(to, bytes, "clipboard", mime);
  lastClipboard = { key, link };
  return link;
}

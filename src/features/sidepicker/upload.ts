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

/**
 * Temporarily keeps uploads on ctrlv.cz and hides the uploader switcher in Settings until the chat overlay is updated.
 * Flip to `true` (and switch `DEFAULT_SETTINGS.uploaderPreset` to `"kappalol"`) to re-enable.
 */
export const UPLOADER_SWITCHER_ENABLED = false;

function activePreset() {
  return UPLOADER_SWITCHER_ENABLED ? useSettings.getState().uploaderPreset : ("ctrlv" as const);
}

async function invokeUpload(bytes: Uint8Array, filename: string, mime: string): Promise<UploadResult> {
  if (bytes.byteLength === 0) throw new Error(t("File is empty."));
  if (bytes.byteLength > MAX_BYTES) throw new Error(t("File is too large (max 50 MB)."));
  const s = useSettings.getState();
  const meta = {
    preset: activePreset(),
    filename,
    mime,
    customUrl: s.uploaderCustomUrl,
    customFormField: s.uploaderCustomField || "file",
    customAuthHeader: s.uploaderCustomHeader,
    customJsonPath: s.uploaderCustomJsonPath,
  };
  try {
    return await invoke<UploadResult>("upload_media", bytes, {
      headers: { "x-upload-meta": encodeURIComponent(JSON.stringify(meta)) },
    });
  } catch (error) {
    throw toKickError(error);
  }
}

/** Uploads PNG bytes using the configured uploader (kappalol.com, ctrlv.cz or custom) and returns the share link. */
export async function uploadImageBytes(bytes: Uint8Array, filename = "image.png", mime = "image/png"): Promise<string> {
  const result = await invokeUpload(bytes, filename, mime);
  return result.link;
}

/** Any picture the browser can decode, re-encoded as PNG (what ctrlv.cz takes). */
async function pngBytes(image: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(image);
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
}

/**
 * Uploads a pasted or dropped image/video file with the configured uploader.
 * Keeps original GIF/WebP/video bytes on kappalol.com and custom uploaders; converts to PNG for ctrlv.cz.
 */
export async function uploadMediaFile(file: File | Blob, fallbackName = "upload"): Promise<string> {
  const preset = activePreset();
  const mime = file.type || "image/png";
  const name = "name" in file && file.name ? file.name : fallbackName;
  if (preset === "ctrlv") {
    if (mime.startsWith("video/")) {
      throw new Error(t("ctrlv.cz only supports images. Switch uploader to kappalol.com in Settings to upload videos."));
    }
    const png = mime === "image/png" ? new Uint8Array(await file.arrayBuffer()) : await pngBytes(file);
    return uploadImageBytes(png, "image.png", "image/png");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  return uploadImageBytes(bytes, name, mime);
}

/** Copies a Discord attachment picture to the configured uploader (its own links expire) and returns the share link. */
export async function reuploadDiscordImage(url: string): Promise<string> {
  const bytes = new Uint8Array(await call<ArrayBuffer>("fetch_discord_image", { url }));
  const preset = activePreset();
  if (preset === "ctrlv") {
    return uploadImageBytes(await pngBytes(new Blob([bytes])), "discord.png", "image/png");
  }
  const ext = /\.(png|jpe?g|webp|gif)(?:\?|$)/i.exec(url)?.[1]?.toLowerCase() ?? "png";
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
  return uploadImageBytes(new Uint8Array(bytes), `discord.${ext}`, mime);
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
  const preset = activePreset();
  const bytes = preset === "ctrlv" ? await pngBytes(image) : new Uint8Array(await image.arrayBuffer());
  const key = `${preset}:${fingerprint(bytes)}`;
  if (lastClipboard?.key === key) return lastClipboard.link;
  const mime = preset === "ctrlv" ? "image/png" : image.type || "image/png";
  const link = await uploadImageBytes(bytes, "clipboard", mime);
  lastClipboard = { key, link };
  return link;
}

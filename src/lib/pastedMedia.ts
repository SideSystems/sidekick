import { call } from "@/lib/ipc";
import { platform, type Platform } from "@/lib/platform";

/** The picture or video in a paste event. */
export function pastedMedia(data: DataTransfer): File | null {
  return [...data.files].find((file) => file.type.startsWith("image/") || file.type.startsWith("video/")) ?? null;
}

/** By the first byte; the native side only hands over these four. */
const TYPES: Record<number, [ext: string, mime: string]> = {
  0x47: ["gif", "image/gif"],
  0x89: ["png", "image/png"],
  0xff: ["jpg", "image/jpeg"],
  0x52: ["webp", "image/webp"],
};

/** The clipboard's picture read by the app itself, for a paste event with nothing in it: WebKitGTK before 2.54 leaves pictures out. */
export async function nativeClipboardImage(on: Platform = platform): Promise<File | null> {
  if (on !== "linux") return null;
  const bytes = await call<ArrayBuffer>("clipboard_image").catch(() => null);
  const type = bytes && TYPES[new Uint8Array(bytes)[0] ?? 0];
  return type ? new File([bytes], `image.${type[0]}`, { type: type[1] }) : null;
}

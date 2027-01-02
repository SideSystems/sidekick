/** The pictures of the partner being edited: bringing one, taking it away, and turning it into what the server takes. */
import { create } from "zustand";
import { base64, BackgroundError, kindOf, MAX_INPUT } from "@/features/supporters/ownBackground";
import { describeError, KickError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { t } from "@/i18n";

export type MediaKind = "icon" | "picture";
export interface Media {
  /** The name of the file. */
  id: string;
  kind: MediaKind;
  status: "pending" | "approved" | "rejected";
}

/** The server takes no more of each kind (server/api/_partnerMedia.js). */
export const MAX_OF_KIND = 20;
const MAX_PICTURE = 1024 * 1024;
const ICON_SIDE = 128;
const PICTURE_SIDE = 1920;

interface MediaState {
  partnerId: number | null;
  items: Media[];
  upload(kind: MediaKind, file: Blob): Promise<void>;
  remove(id: string): Promise<void>;
}

/** The channel may have been opened again while one was on its way, so its list can have it already, or have lost it since. */
const removed = new Set<string>();

export const useMedia = create<MediaState>()((set, get) => {
  /** Another channel may be open by the time the server answers. */
  const changeOf = (partnerId: number | null, change: (items: Media[]) => Media[]) => {
    if (get().partnerId === partnerId) set({ items: change(get().items) });
  };
  return {
    partnerId: null,
    items: [],
    async upload(kind, file) {
      const { partnerId } = get();
      const data = await base64(await (kind === "icon" ? toIcon(file) : toPicture(file)));
      const added = await call<Media>("partners_media", { partnerId, kind, data });
      changeOf(partnerId, (items) => (removed.has(added.id) || items.some((m) => m.id === added.id) ? items : [added, ...items]));
    },
    async remove(id) {
      const { partnerId } = get();
      await call("partners_media_remove", { partnerId, id });
      removed.add(id);
      changeOf(partnerId, (items) => items.filter((m) => m.id !== id));
    },
  };
});

/** Those that can be used: not the ones an admin turned down. */
export const usable = (items: readonly Media[] = []) => new Set(items.filter((m) => m.status !== "rejected").map((m) => m.id));

async function open(file: Blob): Promise<ImageBitmap> {
  if (file.size > MAX_INPUT) throw new BackgroundError("too_large");
  const kind = kindOf(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  if (kind !== "png" && kind !== "jpg" && kind !== "webp") throw new BackgroundError("wrong_type");
  try {
    return await createImageBitmap(file);
  } catch {
    throw new BackgroundError("broken");
  }
}

function draw(width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  paint(context);
  return canvas;
}

async function write(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
  if (!blob) throw new BackgroundError("broken");
  return blob;
}

/** A see-through square with the whole picture in it. */
async function toIcon(file: Blob): Promise<Blob> {
  const image = await open(file);
  const scale = ICON_SIDE / Math.max(image.width, image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  return write(
    draw(ICON_SIDE, ICON_SIDE, (c) => c.drawImage(image, (ICON_SIDE - w) / 2, (ICON_SIDE - h) / 2, w, h)),
    "image/png",
  );
}

async function toPicture(file: Blob): Promise<Blob> {
  const image = await open(file);
  const scale = Math.min(1, PICTURE_SIDE / Math.max(image.width, image.height));
  const [w, h] = [image.width, image.height].map((side) => Math.max(1, Math.round(side * scale))) as [number, number];
  const canvas = draw(w, h, (c) => {
    // Under a see-through picture.
    c.fillStyle = "#121514";
    c.fillRect(0, 0, w, h);
    c.drawImage(image, 0, 0, w, h);
  });
  for (const quality of [0.88, 0.7, 0.45]) {
    const blob = await write(canvas, "image/jpeg", quality);
    if (blob.size <= MAX_PICTURE) return blob;
  }
  throw new BackgroundError("too_heavy");
}

/** What stands under the picture until it is here, and what the colour of the text is chosen by. */
export async function averageColor(file: Blob): Promise<string> {
  const image = await createImageBitmap(file);
  const side = 16;
  const { data } = draw(side, side, (c) => c.drawImage(image, 0, 0, side, side))
    .getContext("2d")!
    .getImageData(0, 0, side, side);
  const mean = [0, 1, 2].map((channel) => {
    let sum = 0;
    for (let i = channel; i < data.length; i += 4) sum += data[i]!;
    return Math.round(sum / (side * side));
  });
  return `#${mean.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function mediaError(error: unknown): string {
  if (error instanceof BackgroundError) {
    switch (error.problem) {
      case "too_large":
        return t("The file is over 10 MB. Choose a smaller one.");
      case "wrong_type":
        return t("This is not a PNG, JPG or WebP picture.");
      case "too_heavy":
        return t("This picture is too detailed for a small file. Try another one.");
      case "broken":
        return t("This file could not be read. It may be damaged.");
    }
  }
  if (error instanceof KickError && error.detail === "too_many")
    return t("You have {count} of them. Remove one first.", { count: MAX_OF_KIND });
  if (error instanceof KickError && error.status === 403)
    return t("You can no longer edit this channel. Your changes stay on this computer.");
  return describeError(error);
}

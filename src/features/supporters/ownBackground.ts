/** Turns the picture or video a supporter chose into a small silent loop, so that every card costs the same to show. */

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { t } from "@/i18n";
import { call } from "@/lib/ipc";
import { supportError } from "./mySupport";

const WIDTH = 570;
const HEIGHT = 428;
const MAX_MS = 8000;
/** A shorter GIF plays a few times over, so that the loop does not stutter. */
const MIN_MS = 3000;
export const MAX_INPUT = 10 * 1024 * 1024;
/** The server takes no more. */
export const MAX_OUTPUT = 1024 * 1024;

type Kind = "gif" | "webp" | "png" | "jpg" | "mp4" | "webm";

/** By the first bytes: a name can say anything. */
export function kindOf(bytes: Uint8Array): Kind | null {
  const text = String.fromCharCode(...bytes.subarray(0, 12));
  if (text.startsWith("GIF8")) return "gif";
  if (text.startsWith("RIFF") && text.slice(8) === "WEBP") return "webp";
  if (text.startsWith("\x89PNG")) return "png";
  if (text.startsWith("\xff\xd8\xff")) return "jpg";
  if (text.slice(4, 8) === "ftyp") return "mp4";
  if (text.startsWith("\x1a\x45\xdf\xa3")) return "webm";
  return null;
}

/** H.264 at the level the app records takes no more than 1280 × 720 points. */
const MAX_AREA = 1280 * 720;
const MAX_SIDE = 1920;

/** The size a picture is kept at: whole, because its owner moves and enlarges it on the card later, and with some points to spare for that. */
export function keptSize(width: number, height: number): [number, number] {
  const cover = Math.max(WIDTH / width, HEIGHT / height);
  const wanted = Math.min(cover * 1.5, Math.max(cover, 1));
  const scale = Math.min(wanted, Math.sqrt(MAX_AREA / (width * height)), MAX_SIDE / Math.max(width, height));
  // Video needs even sides.
  const even = (side: number) => Math.max(2, Math.floor((side * scale) / 2 + 1e-6) * 2);
  return [even(width), even(height)];
}

export type BackgroundProblem = "too_large" | "wrong_type" | "broken" | "too_heavy";
export class BackgroundError extends Error {
  constructor(readonly problem: BackgroundProblem) {
    super(problem);
  }
}

// H.264 plays everywhere the app runs; WebM is for a web view that cannot record it.
const FORMATS = ["video/mp4;codecs=avc1.42E01F", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
const recordable = () => (typeof MediaRecorder === "undefined" ? undefined : FORMATS.find((type) => MediaRecorder.isTypeSupported(type)));

type Paint = (source: CanvasImageSource) => void;
/** Paints one run of the loop in real time. */
interface Play {
  width: number;
  height: number;
  run(paint: Paint, onTime: (ms: number) => void): Promise<void>;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; paint: Paint } {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = keptSize(width, height);
  const context = canvas.getContext("2d")!;
  const paint: Paint = (source) => {
    // Under a see-through picture.
    context.fillStyle = "#121514";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
  };
  return { canvas, paint };
}

async function record(play: Play, type: string, bitrate: number, onProgress: (done: number) => void): Promise<Blob> {
  const { canvas, paint } = makeCanvas(play.width, play.height);
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: type, videoBitsPerSecond: bitrate });
  const chunks: Blob[] = [];
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const stopped = new Promise((resolve, reject) => {
    recorder.onstop = resolve;
    recorder.onerror = reject;
  });
  let started = false;
  try {
    await play.run(
      (frame) => {
        paint(frame);
        // Not before the first picture, or the loop would begin with an empty one.
        if (!started) recorder.start();
        started = true;
      },
      (ms) => onProgress(Math.min(1, ms / MAX_MS)),
    );
  } finally {
    if (started) recorder.stop();
  }
  if (!started) throw new BackgroundError("broken");
  await stopped;
  return new Blob(chunks, { type });
}

/** One picture. JPEG, because WebKit cannot write WebP. */
async function still(source: CanvasImageSource, width: number, height: number): Promise<Blob> {
  const { canvas, paint } = makeCanvas(width, height);
  paint(source);
  for (const quality of [0.9, 0.6]) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new BackgroundError("broken");
    if (blob.size <= MAX_OUTPUT) return blob;
  }
  throw new BackgroundError("too_large");
}

async function loop(play: Play, type: string, onProgress: (done: number) => void): Promise<Blob> {
  for (const bitrate of [900_000, 400_000]) {
    const blob = await record(play, type, bitrate, onProgress);
    if (blob.size <= MAX_OUTPUT) return blob;
  }
  throw new BackgroundError("too_heavy");
}

/** The frames of a GIF or WebP; null for a single one, or where the web view cannot read them. */
async function animation(data: ArrayBuffer, type: string): Promise<{ play: Play; close(): void } | null> {
  if (typeof ImageDecoder === "undefined" || !(await ImageDecoder.isTypeSupported(type))) return null;
  const decoder = new ImageDecoder({ data, type });
  // The number of frames is known only when both are done.
  await Promise.all([decoder.tracks.ready, decoder.completed]);
  const frames = decoder.tracks.selectedTrack?.frameCount ?? 1;
  if (frames < 2) {
    decoder.close();
    return null;
  }
  const { image: first } = await decoder.decode({ frameIndex: 0 });
  const { displayWidth: width, displayHeight: height } = first;
  first.close();
  const run: Play["run"] = async (paint, onTime) => {
    const start = performance.now();
    let at = 0;
    for (let i = 0; at < MAX_MS && (i % frames !== 0 || at < MIN_MS); i++) {
      const { image } = await decoder.decode({ frameIndex: i % frames });
      await wait(start + at - performance.now());
      paint(image);
      // Browsers show a frame without a time for a tenth of a second.
      at += image.duration ? image.duration / 1000 : 100;
      image.close();
      onTime(at);
    }
    await wait(start + Math.min(at, MAX_MS) - performance.now());
  };
  return { play: { width, height, run }, close: () => decoder.close() };
}

async function fromVideo(file: Blob, onProgress: (done: number) => void): Promise<Blob> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.src = url;
  const ready = () =>
    new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new BackgroundError("broken"));
    });
  try {
    await ready();
    const type = recordable();
    if (!type) return await still(video, video.videoWidth, video.videoHeight);
    const run: Play["run"] = async (paint, onTime) => {
      video.currentTime = 0;
      await video.play();
      while (!video.ended && video.currentTime * 1000 < MAX_MS) {
        if (video.error) throw new BackgroundError("broken");
        paint(video);
        onTime(video.currentTime * 1000);
        await wait(30);
      }
      video.pause();
    };
    return await loop({ width: video.videoWidth, height: video.videoHeight, run }, type, onProgress);
  } finally {
    video.removeAttribute("src");
    URL.revokeObjectURL(url);
  }
}

/** `onProgress` gets 0 to 1; a video or GIF is recorded in real time, so it takes up to 8 seconds. */
export async function toBackground(file: Blob, onProgress: (done: number) => void): Promise<Blob> {
  if (file.size > MAX_INPUT) throw new BackgroundError("too_large");
  const data = await file.arrayBuffer();
  const kind = kindOf(new Uint8Array(data, 0, Math.min(12, data.byteLength)));
  if (!kind) throw new BackgroundError("wrong_type");
  try {
    if (kind === "mp4" || kind === "webm") return await fromVideo(new Blob([data], { type: `video/${kind}` }), onProgress);
    const type = recordable();
    const moving = type && (kind === "gif" || kind === "webp") ? await animation(data, `image/${kind}`) : null;
    if (type && moving) {
      try {
        return await loop(moving.play, type, onProgress);
      } finally {
        moving.close();
      }
    }
    const picture = await createImageBitmap(new Blob([data]));
    return await still(picture, picture.width, picture.height);
  } catch (error) {
    throw error instanceof BackgroundError ? error : new BackgroundError("broken");
  }
}

/** An uploaded file as an address the page may load; null until it is here. It comes through Rust, never from another server. */
export function useBackgroundFile(id: string, waiting: boolean): string | null {
  const { data } = useQuery({
    queryKey: ["own-background", id],
    queryFn: () => call<ArrayBuffer>("supporters_background_file", { id, waiting }),
    // A file never changes: a new upload has a new name.
    staleTime: Infinity,
    retry: false,
  });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    const made = URL.createObjectURL(new Blob([data], { type: id.endsWith(".jpg") ? "image/jpeg" : `video/${id.split(".")[1]}` }));
    setUrl(made);
    return () => {
      setUrl(null);
      URL.revokeObjectURL(made);
    };
  }, [data, id]);
  return url;
}

export async function base64(blob: Blob): Promise<string> {
  const reader = new FileReader();
  await new Promise((resolve, reject) => {
    reader.onload = resolve;
    reader.onerror = () => reject(new BackgroundError("broken"));
    reader.readAsDataURL(blob);
  });
  return String(reader.result).split(",")[1] ?? "";
}

/** Makes the file small and sends it. Others see it once it is approved. */
export async function uploadBackground(file: Blob, onProgress: (done: number) => void): Promise<void> {
  await call("supporters_background", { data: await base64(await toBackground(file, onProgress)) });
}

export const removeBackground = () => call("supporters_background_remove");
export const reportBackground = (id: string) => call("supporters_background_report", { id });

export function backgroundError(error: unknown): string {
  if (!(error instanceof BackgroundError)) return supportError(error);
  switch (error.problem) {
    case "too_large":
      return t("The file is over 10 MB. Choose a smaller one.");
    case "wrong_type":
      return t("This is not a GIF, WebP, PNG, JPG, MP4 or WebM file.");
    case "too_heavy":
      return t("Too much moves in this video for a small file. Try a calmer one.");
    case "broken":
      return t("This file could not be read. It may be damaged.");
  }
}

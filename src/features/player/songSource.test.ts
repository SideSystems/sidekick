import { expect, it, vi } from "vitest";
import { MpvEngine } from "./mpvEngine";
import { MpvMedia } from "./mpvMedia";
import type { PlaybackEngine } from "./playbackEngine";
import { songSource } from "./songSource";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => undefined) }));

it("listens to mpv itself, and to the <video> once hls.js took over", () => {
  const nothing = () => undefined;
  const engine = new MpvEngine(
    { onQualities: nothing, onLevelPlaying: nothing, onNeedsNewSource: nothing },
    { preference: "auto", lowLatency: true },
  );
  const media = new MpvMedia({
    src: "https://example.invalid/a.m3u8",
    startAt: 0,
    preference: "auto",
    onQualities: nothing,
    onLevel: nothing,
    onFatal: nothing,
  });
  const hls = { kind: "hls" } as PlaybackEngine;
  const video = { paused: false } as HTMLVideoElement;

  expect(songSource(engine, null)).toBe(engine);
  expect(songSource(media, null)).toBe(media);
  expect(songSource(hls, video)).toBe(video);
  expect(songSource(video, video)).toBe(video);
  expect(songSource(null, null)).toBeNull();
});

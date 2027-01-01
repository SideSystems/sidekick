import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSettings } from "@/features/settings/settings";
import { loadHlsMedia } from "./hlsMedia";

const fake = vi.hoisted(() => {
  class FakeHls {
    static last: FakeHls;
    readonly handlers = new Map<string, (event: string, data: unknown) => void>();
    loadLevel = -1;
    recoverMediaError = vi.fn();
    loadSource = vi.fn();
    attachMedia = vi.fn();
    destroy = vi.fn();
    constructor(readonly config: Record<string, unknown>) {
      FakeHls.last = this;
    }
    on(event: string, cb: (event: string, data: unknown) => void): void {
      this.handlers.set(event, cb);
    }
    emit(event: string, data: unknown): void {
      this.handlers.get(event)?.(event, data);
    }
  }
  return { FakeHls };
});
vi.mock("hls.js", async (original) => ({ ...(await original<object>()), default: fake.FakeHls }));

function load(over: Partial<Parameters<typeof loadHlsMedia>[1]> = {}) {
  const video = Object.assign(new EventTarget(), {
    play: vi.fn(() => Promise.resolve()),
    load: vi.fn(),
    removeAttribute: vi.fn(),
    currentTime: 0,
    src: "",
  });
  const callbacks = { onQualities: vi.fn(), onLevel: vi.fn(), onFailed: vi.fn() };
  const options = { src: "https://example.invalid/master.m3u8", startAt: 0, ...callbacks, ...over };
  return { video, ...callbacks, loaded: loadHlsMedia(video as unknown as HTMLVideoElement, options) };
}

const LEVELS = { levels: [{ height: 480 }, { height: 1080, frameRate: 60 }] };

beforeEach(() => useSettings.setState({ quality: "auto" }));

describe("loadHlsMedia", () => {
  it("starts at the spot, in the preferred quality, and changes it", () => {
    useSettings.setState({ quality: 720 });
    const { video, onQualities, loaded } = load({ startAt: 40 });
    const hls = fake.FakeHls.last;
    expect(hls.config.startPosition).toBe(40);
    hls.emit("hlsManifestParsed", LEVELS);
    expect(onQualities).toHaveBeenCalledWith([
      { level: 1, height: 1080, label: "1080p60" },
      { level: 0, height: 480, label: "480p" },
    ]);
    expect(hls.loadLevel).toBe(0);
    expect(video.play).toHaveBeenCalledTimes(1);
    loaded.setPreference(1080);
    expect(hls.loadLevel).toBe(1);
    loaded.destroy();
    expect(hls.destroy).toHaveBeenCalledTimes(1);
  });

  it("does not play what is to stay paused", () => {
    const { video } = load({ autoplay: false });
    fake.FakeHls.last.emit("hlsManifestParsed", LEVELS);
    expect(video.play).not.toHaveBeenCalled();
  });

  it("recovers twice from media errors, then fails", () => {
    const { onFailed } = load();
    const hls = fake.FakeHls.last;
    for (let i = 0; i < 3; i++) hls.emit("hlsError", { fatal: true, type: "mediaError" });
    expect(hls.recoverMediaError).toHaveBeenCalledTimes(2);
    expect(onFailed).toHaveBeenCalledTimes(1);
  });

  it("plays a Medal clip without CORS, which its host does not do", () => {
    expect(load({ src: "https://cdn.medal.tv/a.mp4?auth=x" }).video).toMatchObject({ crossOrigin: null });
  });

  it("plays an mp4 as a file", () => {
    const { video, onFailed, loaded } = load({ src: "https://example.invalid/clip.mp4", startAt: 3 });
    expect(video).toMatchObject({ src: "https://example.invalid/clip.mp4", currentTime: 3, crossOrigin: "anonymous" });
    expect(video.play).toHaveBeenCalledTimes(1);
    video.dispatchEvent(new Event("error"));
    loaded.destroy();
    video.dispatchEvent(new Event("error"));
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(video.removeAttribute).toHaveBeenCalledWith("src");
  });
});

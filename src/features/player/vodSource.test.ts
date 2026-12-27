import type { HlsConfig, LoaderCallbacks, LoaderConfiguration, PlaylistLoaderContext } from "hls.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { call } from "@/lib/ipc";
import { isKickSignedVod, isPlainFile, vodLoaderConfig } from "./vodSource";

vi.mock("@/lib/ipc", () => ({ call: vi.fn() }));

const SIGNED = "https://web.kick.com/api/v1/stream/manifest.m3u8?init=abc";

describe("isPlainFile", () => {
  it("knows an mp4 and a kappalol video from a playlist", () => {
    expect(isPlainFile("https://d1ndex63qxojbr.cloudfront.net/clip.mp4?sig=1")).toBe(true);
    expect(isPlainFile("https://kappalol.com/eSoPap")).toBe(true);
    expect(isPlainFile("https://stream.kick.com/a/media/hls/master.m3u8")).toBe(false);
    expect(isPlainFile("not a url")).toBe(false);
  });
});

describe("isKickSignedVod", () => {
  it("is true only for web.kick.com's signed manifest", () => {
    expect(isKickSignedVod(SIGNED)).toBe(true);
    expect(isKickSignedVod("https://web.kick.com/api/v1/other.m3u8")).toBe(false);
    expect(isKickSignedVod("https://stream.kick.com/a/media/hls/master.m3u8")).toBe(false);
    expect(isKickSignedVod("not a url")).toBe(false);
  });
});

describe("vodLoaderConfig", () => {
  beforeEach(() => vi.mocked(call).mockReset());

  it("loads the master of a signed Kick recording natively: it has no CORS headers for tauri://localhost", async () => {
    vi.mocked(call).mockResolvedValue("#EXTM3U");
    const { pLoader } = vodLoaderConfig(SIGNED);
    expect(pLoader).toBeDefined();
    const loader = new pLoader!({ loader: class {} } as unknown as HlsConfig);
    const text = await new Promise((resolve, reject) => {
      loader.load(
        { type: "manifest", url: SIGNED, responseType: "text" } as PlaylistLoaderContext,
        {} as LoaderConfiguration,
        { onSuccess: (r) => resolve(r.data), onError: reject, onTimeout: reject } as LoaderCallbacks<PlaylistLoaderContext>,
      );
    });
    expect(text).toBe("#EXTM3U");
    expect(call).toHaveBeenCalledWith("fetch_master_playlist", { url: SIGNED });
  });

  it("leaves recordings on Kick's CDN to hls.js", () => {
    expect(vodLoaderConfig("https://stream.kick.com/a/media/hls/master.m3u8")).toEqual({});
  });
});

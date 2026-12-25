import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MultiPlayer } from "@/features/multistream/MultiPlayer";
import { MpvEngine } from "./mpvEngine";
import { NativePlayer } from "./NativePlayer";

const mocks = vi.hoisted(() => ({ live: true, engine: null as unknown, useVideoHole: vi.fn() }));
vi.mock("./playbackSource", async (original) => ({
  ...(await original<typeof import("./playbackSource")>()),
  usePlaybackSource: () => ({ data: { live: mocks.live } }),
}));
vi.mock("./useEngineKind", () => ({ useEngineKind: () => ({ kind: "mpv", giveUp: () => undefined }) }));
vi.mock("./videoHole", async (original) => ({
  ...(await original<typeof import("./videoHole")>()),
  useVideoHole: mocks.useVideoHole,
}));
vi.mock("./PlayerControls", async (original) => ({
  ...(await original<typeof import("./PlayerControls")>()),
  PlayerControls: () => null,
}));
vi.mock("./playerHandoff", async (original) => ({
  ...(await original<typeof import("./playerHandoff")>()),
  adoptPlayer: () => ({ engine: mocks.engine, video: null }),
}));

const ground = (page: ReactNode) =>
  /^<div[^>]*>/.exec(renderToStaticMarkup(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>))?.[0];
const tile = (
  <MultiPlayer slug="xqc" sound={{ volume: 1, muted: false }} onSound={() => {}} quality="auto" onQuality={() => {}} small={false} />
);

// mpv keeps the last frame of a stream that ended: nothing of it may show behind "is offline".
describe("the picture of a channel that went offline", () => {
  beforeEach(() => {
    mocks.useVideoHole.mockClear();
    mocks.engine = new MpvEngine(
      { onQualities() {}, onReconnecting() {}, onFatal() {}, onLiveEdge() {} } as unknown as ConstructorParameters<typeof MpvEngine>[0],
      { preference: "auto", lowLatency: true },
    );
  });

  it.each([
    ["the channel page", <NativePlayer slug="xqc" />],
    ["a tile", tile],
  ])("goes from %s", (_, page) => {
    mocks.live = true;
    expect(ground(page)).toContain("data-hole-path");
    mocks.live = false;
    expect(ground(page)).not.toContain("data-hole-path");
  });

  it("closes the hole of a tile until the stream is back", () => {
    const hole = () => mocks.useVideoHole.mock.lastCall?.[1];
    mocks.live = false;
    ground(tile);
    expect(hole()).toBeNull();
    mocks.live = true;
    ground(tile);
    expect(hole()).toMatchObject({ player: (mocks.engine as MpvEngine).player });
  });
});

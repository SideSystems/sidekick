import { describe, expect, it, vi } from "vitest";

const live = new Set(["streamer"]);
vi.mock("@/platforms/twitch/live", () => ({
  getTwitchUsers: vi.fn(async (logins: string[]) => ({
    identities: [],
    streams: logins.filter((l) => live.has(l)).map((slug) => ({ slug })),
  })),
}));
const twitchGql = vi.fn(async () => ({ data: { streamPlaybackAccessToken: { value: '{"a":1}', signature: "SIG" } } }));
vi.mock("@/platforms/twitch/gql", () => ({ twitchGql }));

const { twitchPlayback, twitchAdHandler } = await import("./playbackSource");

const askedPlayerType = (call: number) => /playerType: "(\w+)"/.exec(String((twitchGql.mock.calls[call] as unknown[])[0]))?.[1];

describe("twitchAdHandler", () => {
  it("asks for the embed player and switches to popout once, on the first ad", async () => {
    twitchGql.mockClear();
    await twitchPlayback("streamer");
    expect(askedPlayerType(0)).toBe("embed");

    const ads: boolean[] = [];
    const loaded: string[] = [];
    const onAd = twitchAdHandler(
      "streamer",
      (playing) => ads.push(playing),
      (url) => loaded.push(url),
      () => true,
    );
    onAd(true);
    await vi.waitFor(() => expect(loaded).toHaveLength(1));
    expect(askedPlayerType(1)).toBe("popout");
    expect(ads).toEqual([true, false]);

    onAd(true);
    await Promise.resolve();
    expect(twitchGql).toHaveBeenCalledTimes(2);
  });
});

describe("twitchPlayback", () => {
  it("is offline when the channel has no stream, though Twitch hands out a token anyway", async () => {
    expect(await twitchPlayback("matysek69")).toEqual({ live: false, playbackUrl: null });
    expect(twitchGql).not.toHaveBeenCalled();
  });

  it("builds the Usher playlist URL with the encoded token when the channel is live", async () => {
    const { live, playbackUrl } = await twitchPlayback("streamer");
    expect(live).toBe(true);
    const url = new URL(playbackUrl!);
    expect(url.origin + url.pathname).toBe("https://usher.ttvnw.net/api/channel/hls/streamer.m3u8");
    expect(url.searchParams.get("sig")).toBe("SIG");
    expect(url.searchParams.get("token")).toBe('{"a":1}');
  });

  it("is not live when GQL hands out no token", async () => {
    twitchGql.mockResolvedValueOnce({ data: {} } as never);
    expect(await twitchPlayback("streamer")).toEqual({ live: false, playbackUrl: null });
  });
});

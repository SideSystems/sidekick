import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KickError } from "@/kick/errors";
import { recognizeSong, toPcm16 } from "@/kick/thirdParty/shazam";
import { ListenError, listenForSong } from "./listen";

vi.mock("@/kick/thirdParty/shazam", async (original) => ({ ...(await original<object>()), recognizeSong: vi.fn() }));

const song = { title: "Blue", artist: "Someone", url: null, cover: null, apple_music: null };
const pcm = (seconds: number, level: number) => toPcm16([new Float32Array(seconds * 16_000).fill(level)]);
const loud = (seconds: number) => pcm(seconds, 0.5);
const recognize = vi.mocked(recognizeSong);

let abort: AbortController;
const lastSeconds = vi.fn<(seconds: number) => Promise<Uint8Array>>();
const player = { staysPaused: false, lastSeconds };
/** Each test starts long after the last one's requests. */
let clock = Date.now();
/** The outcome, held so that a rejection during the timers is not an unhandled one. */
const listen = (source = player) =>
  listenForSong(abort.signal, source).then(
    (found) => ({ found }),
    (error: unknown) => ({ error }),
  );

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime((clock += 60_000));
  abort = new AbortController();
  lastSeconds.mockReset().mockImplementation(async () => loud(12));
  recognize.mockReset().mockResolvedValue(null);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("listening to a player that knows what it played", () => {
  it("asks at once when enough was already heard", async () => {
    recognize.mockResolvedValue(song);
    await expect(listen()).resolves.toEqual({ found: song });
    expect(lastSeconds).toHaveBeenCalledWith(12);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("waits for 4 s of sound after a start, without spending a request", async () => {
    lastSeconds.mockResolvedValueOnce(loud(0)).mockRejectedValueOnce(new Error("nothing is playing")).mockResolvedValueOnce(loud(4));
    recognize.mockResolvedValue(song);
    const outcome = listen();
    await vi.advanceTimersByTimeAsync(1_900);
    expect(recognize).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    await expect(outcome).resolves.toEqual({ found: song });
    expect(recognize).toHaveBeenCalledTimes(1);
  });

  it("asks three times, 6 s apart, then gives up", async () => {
    const outcome = listen();
    for (const [ms, asked] of [
      [5_900, 1],
      [100, 2],
      [5_900, 2],
      [100, 3],
    ] as const) {
      await vi.advanceTimersByTimeAsync(ms);
      expect(recognize).toHaveBeenCalledTimes(asked);
    }
    await expect(outcome).resolves.toEqual({ found: null });
  });

  it("stops at once when cancelled between requests", async () => {
    const outcome = listen();
    await vi.advanceTimersByTimeAsync(3_000);
    abort.abort();
    expect(await outcome).toEqual({ error: expect.any(ListenError) });
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(recognize).toHaveBeenCalledTimes(1);
  });

  it("asks nothing when it was cancelled while the player answered", async () => {
    let answer: (heard: Uint8Array) => void = () => undefined;
    lastSeconds.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const outcome = listen();
    abort.abort();
    expect(await outcome).toEqual({ error: expect.any(ListenError) });
    answer(loud(12));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(recognize).not.toHaveBeenCalled();
  });

  it("says so when no sound comes for 12 s", async () => {
    lastSeconds.mockImplementation(async () => loud(0));
    const outcome = listen();
    await vi.advanceTimersByTimeAsync(12_000);
    expect(await outcome).toEqual({ error: new ListenError("There is no sound to listen to yet.") });
    expect(recognize).not.toHaveBeenCalled();
  });

  it("sends nothing when it is silent", async () => {
    lastSeconds.mockImplementation(async () => pcm(12, 0));
    expect(await listen()).toEqual({ error: new ListenError("Heard nothing: is it muted?") });
    expect(recognize).not.toHaveBeenCalled();
  });

  it("does not listen to a paused player", async () => {
    expect(await listen({ staysPaused: true, lastSeconds })).toEqual({ error: new ListenError("Play it first.") });
    expect(lastSeconds).not.toHaveBeenCalled();
  });

  it("holds back a fourth request within 12 s, however often it is started again", async () => {
    recognize.mockResolvedValue(song);
    for (let i = 0; i < 3; i++) await listen();
    await vi.advanceTimersByTimeAsync(2_000);
    const outcome = listen();
    await vi.advanceTimersByTimeAsync(9_900);
    expect(recognize).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(100);
    await expect(outcome).resolves.toEqual({ found: song });
    expect(recognize).toHaveBeenCalledTimes(4);
  });

  it("explains too many requests", async () => {
    recognize.mockRejectedValue(new KickError("http", "HTTP 429", { status: 429 }));
    expect(await listen()).toEqual({ error: new ListenError("Shazam says too many requests. Wait a minute and try again.") });
  });
});

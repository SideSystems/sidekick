import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveSource } from "./liveSource";
import type { PlaybackState } from "./playbackSource";

const live = (playbackUrl: string | null = "fresh"): { data: PlaybackState } => ({ data: { live: true, playbackUrl } });
const refetch = vi.fn<() => Promise<{ data?: PlaybackState | null }>>();
const onReconnecting = vi.fn();
const load = vi.fn();
let source: LiveSource;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  refetch.mockResolvedValue(live());
  source = new LiveSource(refetch, onReconnecting);
});
afterEach(() => vi.useRealTimers());

describe("the first load", () => {
  it("loads once: a refetched URL must not interrupt playback", () => {
    const connection = source.connect(load);
    connection.start("a");
    connection.start("b");
    expect(load.mock.calls).toEqual([["a"]]);
  });

  it("loads nothing into an engine that plays already", () => {
    const connection = source.connect(load, { playing: true });
    connection.start("a");
    expect(load).not.toHaveBeenCalled();
  });

  it("loads again into the next engine", () => {
    const first = source.connect(load);
    first.start("a");
    first.close();
    source.connect(load).start("b");
    expect(load.mock.calls).toEqual([["a"], ["b"]]);
  });
});

describe("a reload", () => {
  it("says so at once, waits, then loads the fresh URL", async () => {
    source.connect(load).reload();
    expect(onReconnecting).toHaveBeenLastCalledWith(true);
    await vi.advanceTimersByTimeAsync(999);
    expect(refetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(load.mock.calls).toEqual([["fresh"]]);
  });

  it("waits longer each time without a URL, and starts over once it plays", async () => {
    refetch.mockResolvedValue(live(null));
    const connection = source.connect(load);
    connection.reload();
    const asked: number[] = [];
    let last = Date.now();
    refetch.mockImplementation(async () => {
      asked.push(Date.now() - last);
      last = Date.now();
      return live(null);
    });
    await vi.advanceTimersByTimeAsync(100_000);
    expect(asked).toEqual([1_000, 2_000, 5_000, 10_000, 20_000, 30_000, 30_000]);
    connection.close();
    source.played();
    source.connect(load).reload();
    last = Date.now();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(asked.at(-1)).toBe(1_000);
  });

  it("goes on counting with another engine", async () => {
    const first = source.connect(load);
    first.reload();
    first.close();
    source.connect(load).reload();
    await vi.advanceTimersByTimeAsync(1_999);
    expect(refetch).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("stops when the stream is over", async () => {
    refetch.mockResolvedValue({ data: { live: false, playbackUrl: null } });
    source.connect(load).reload();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(onReconnecting).toHaveBeenLastCalledWith(false);
    expect(refetch).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
  });

  it("loads nothing once closed, waiting or already asking", async () => {
    const waiting = source.connect(load);
    waiting.reload();
    waiting.close();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(refetch).not.toHaveBeenCalled();

    let answer: (value: { data: PlaybackState }) => void = () => undefined;
    refetch.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const asking = source.connect(load);
    asking.reload();
    await vi.advanceTimersByTimeAsync(5_000);
    asking.close();
    answer(live());
    await vi.advanceTimersByTimeAsync(0);
    asking.reload();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(load).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from "vitest";
import type { HlsEngine } from "./hlsEngine";
import {
  adoptPlayer,
  destroySoon,
  holdUntilTilePlays,
  keepEngine,
  markTilePlaying,
  parkPlayer,
  playsNatively,
  registerNativePlayer,
  releaseHeldPlayer,
  requestHandoff,
  whenTilePlaying,
} from "./playerHandoff";
import type { PlaybackEngine } from "./playbackEngine";

/** Just enough of the DOM for the parking spot: elements that know whether they are in the page. */
type FakeElement = {
  isConnected: boolean;
  style: { cssText: string };
  setAttribute(): void;
  appendChild(child: FakeElement): void;
  remove(): void;
};
const element = (): FakeElement => ({
  isConnected: false,
  style: { cssText: "" },
  setAttribute: () => undefined,
  appendChild(child) {
    child.isConnected = true;
  },
  remove() {
    this.isConnected = false;
  },
});
vi.stubGlobal("document", { createElement: element, body: { appendChild: (child: FakeElement) => void (child.isConnected = true) } });
const video = () => element() as unknown as HTMLVideoElement;

const fakeEngine = () => ({ kind: "hls", destroy: vi.fn() }) as unknown as HlsEngine & { destroy: ReturnType<typeof vi.fn> };
const fakeMpv = () => ({ kind: "mpv", destroy: vi.fn() }) as unknown as PlaybackEngine & { destroy: ReturnType<typeof vi.fn> };

describe("player handoff", () => {
  it("parks only the player asked for, and hands it to the tile of the same channel", () => {
    const engine = fakeEngine();
    const player = video();
    expect(parkPlayer("rivercat", engine, player)).toBe(false);
    requestHandoff("RiverCat");
    expect(parkPlayer("rivercat", engine, player)).toBe(true);
    expect(player.isConnected).toBe(true);
    expect(adoptPlayer("xqc")).toBeNull();
    const adopted = adoptPlayer("rivercat");
    expect(adopted).toEqual({ engine, video: player });
    // Development mode's second setup gets the same player.
    expect(adoptPlayer("rivercat")).toBe(adopted);
    expect(engine.destroy).not.toHaveBeenCalled();
  });

  it("lets a parked player nobody takes go, and keeps an engine set to be destroyed if it is kept in time", () => {
    vi.useFakeTimers();
    const engine = fakeEngine();
    const player = video();
    requestHandoff("nightowl");
    parkPlayer("nightowl", engine, player);
    vi.advanceTimersByTime(5_000);
    expect(engine.destroy).toHaveBeenCalledOnce();
    expect(player.isConnected).toBe(false);

    const other = fakeEngine();
    destroySoon(other);
    keepEngine(other);
    vi.runAllTimers();
    expect(other.destroy).not.toHaveBeenCalled();
    destroySoon(other);
    vi.runAllTimers();
    expect(other.destroy).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("mpv engines are never parked", () => {
    const engine = fakeMpv();
    const player = video();
    requestHandoff("mullersie");
    expect(parkPlayer("mullersie", engine, player)).toBe(false);
    expect(player.isConnected).toBe(false);
    expect(adoptPlayer("mullersie")).toBeNull();
    // The handoff asked for is still there for the native player to take.
    expect(holdUntilTilePlays("mullersie", engine)).toBe(true);
    releaseHeldPlayer();
    expect(engine.destroy).toHaveBeenCalledOnce();
  });

  it("whenTilePlaying resolves on markTilePlaying and on timeout", async () => {
    vi.useFakeTimers();
    const marked = vi.fn();
    void whenTilePlaying("RiverCat").then(marked);
    markTilePlaying("xqc");
    await vi.advanceTimersByTimeAsync(0);
    expect(marked).not.toHaveBeenCalled();
    markTilePlaying("rivercat");
    await vi.advanceTimersByTimeAsync(0);
    expect(marked).toHaveBeenCalledOnce();

    const timedOut = vi.fn();
    void whenTilePlaying("nightowl", 8_000).then(timedOut);
    await vi.advanceTimersByTimeAsync(7_999);
    expect(timedOut).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(timedOut).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("holds an mpv engine asked to go on in the multistream until its tile plays, then closes it", async () => {
    vi.useFakeTimers();
    const engine = fakeMpv();
    expect(holdUntilTilePlays("rivercat", engine)).toBe(false);
    requestHandoff("rivercat");
    expect(holdUntilTilePlays("rivercat", engine)).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(engine.destroy).not.toHaveBeenCalled();
    markTilePlaying("rivercat");
    await vi.advanceTimersByTimeAsync(0);
    expect(engine.destroy).toHaveBeenCalledOnce();

    // Nobody plays: closed after the timeout anyway.
    const lonely = fakeMpv();
    requestHandoff("nightowl");
    holdUntilTilePlays("nightowl", lonely);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(lonely.destroy).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("closes a held engine before a new native player opens, and only once", async () => {
    vi.useFakeTimers();
    const held = fakeMpv();
    requestHandoff("rivercat");
    holdUntilTilePlays("rivercat", held);
    releaseHeldPlayer();
    expect(held.destroy).toHaveBeenCalledOnce();
    // The tile playing later must not close anything again (a newer native player may be playing by then).
    markTilePlaying("rivercat");
    await vi.advanceTimersByTimeAsync(8_000);
    expect(held.destroy).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });

  it("knows which channel plays in the native player (no glide into its tile)", () => {
    expect(playsNatively("rivercat")).toBe(false);
    const unregister = registerNativePlayer("RiverCat");
    expect(playsNatively("rivercat")).toBe(true);
    expect(playsNatively("xqc")).toBe(false);
    unregister();
    expect(playsNatively("rivercat")).toBe(false);
  });
});

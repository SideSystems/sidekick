import { describe, expect, it, vi } from "vitest";
import type { HlsEngine } from "./hlsEngine";
import { adoptPlayer, destroySoon, keepEngine, parkPlayer, playsNatively, registerNativePlayer, requestHandoff } from "./playerHandoff";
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

  it("hands a native player on without a <video>, and leaves it playing", () => {
    vi.useFakeTimers();
    const engine = fakeMpv();
    requestHandoff("mullersie");
    expect(parkPlayer("mullersie", engine, null)).toBe(true);
    expect(adoptPlayer("xqc")).toBeNull();
    expect(adoptPlayer("mullersie")).toEqual({ engine, video: null });
    vi.runAllTimers();
    expect(engine.destroy).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("closes a native player nobody takes once", () => {
    vi.useFakeTimers();
    const engine = fakeMpv();
    requestHandoff("nightowl");
    parkPlayer("nightowl", engine, null);
    vi.advanceTimersByTime(4_999);
    expect(engine.destroy).not.toHaveBeenCalled();
    vi.advanceTimersByTime(20_000);
    expect(engine.destroy).toHaveBeenCalledOnce();
    expect(adoptPlayer("nightowl")).toBeNull();
    vi.useRealTimers();
  });

  it("closes the player parked before when another is parked", () => {
    vi.useFakeTimers();
    const [first, second] = [fakeMpv(), fakeMpv()];
    requestHandoff("rivercat");
    parkPlayer("rivercat", first, null);
    requestHandoff("xqc");
    parkPlayer("xqc", second, null);
    expect(first.destroy).toHaveBeenCalledOnce();
    expect(second.destroy).not.toHaveBeenCalled();
    expect(adoptPlayer("xqc")).toEqual({ engine: second, video: null });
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

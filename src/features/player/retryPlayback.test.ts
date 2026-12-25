import { describe, expect, it, vi } from "vitest";
import { mpvMayPlay, retryPlayback, retryWithoutMpv } from "./retryPlayback";

describe("retryPlayback", () => {
  it("opens it again once the new address is there", async () => {
    let answer = () => {};
    const remount = vi.fn();
    const done = retryPlayback(() => new Promise<void>((resolve) => (answer = resolve)), remount);
    await Promise.resolve();
    expect(remount).not.toHaveBeenCalled();
    answer();
    await done;
    expect(remount).toHaveBeenCalledTimes(1);
  });

  it("opens it again also when there is none", async () => {
    const remount = vi.fn();
    await retryPlayback(() => Promise.reject(new Error("offline")), remount);
    expect(remount).toHaveBeenCalledTimes(1);
  });

  it("opens it at once when there is nobody to ask", () => {
    const remount = vi.fn();
    void retryPlayback(undefined, remount);
    expect(remount).toHaveBeenCalledTimes(1);
  });
});

describe("retryWithoutMpv", () => {
  it("leaves mpv out only when it failed before it knew the recording's length", () => {
    expect(retryWithoutMpv(true, { duration: NaN })).toBe(true);
    // It had played: a lost connection, say.
    expect(retryWithoutMpv(true, { duration: 3600 })).toBe(false);
    // hls.js in a <video>: there is no mpv to leave out.
    expect(retryWithoutMpv(false, { duration: NaN })).toBe(false);
  });
});

describe("mpvMayPlay", () => {
  it("gives mpv the fresh address of one that had run out", () => {
    expect(mpvMayPlay("https://clip/?sig=old", [])).toBe(true);
    expect(mpvMayPlay("https://clip/?sig=new", ["https://clip/?sig=old"])).toBe(true);
  });

  it("leaves the address mpv could not open to hls.js", () => {
    expect(mpvMayPlay("https://clip/", ["https://clip/"])).toBe(false);
  });

  it("gives mpv up when the fresh address did not open either, though every look-up brings another", () => {
    expect(mpvMayPlay("https://clip/?sig=3", ["https://clip/?sig=1", "https://clip/?sig=2"])).toBe(false);
  });
});

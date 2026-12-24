import { describe, expect, it, vi } from "vitest";
import { retryPlayback, retryWithoutMpv } from "./retryPlayback";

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

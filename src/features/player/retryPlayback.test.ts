import { describe, expect, it, vi } from "vitest";
import { retryPlayback } from "./retryPlayback";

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

import { beforeEach, describe, expect, it, vi } from "vitest";
import { logToFile } from "@/lib/logger";
import { keepScreenOn } from "./screenLock";

vi.mock("@/lib/logger", () => ({ logToFile: vi.fn() }));

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("keepScreenOn", () => {
  const doc = Object.assign(new EventTarget(), { hidden: false });
  let locks: Array<{ released: boolean; release: () => Promise<void> }>;
  const request = vi.fn(() => {
    const lock = { released: false, release: () => Promise.resolve(void (lock.released = true)) };
    locks.push(lock);
    return Promise.resolve(lock);
  });
  const held = () => locks.filter((lock) => !lock.released).length;

  beforeEach(() => {
    locks = [];
    doc.hidden = false;
    vi.stubGlobal("document", doc);
    vi.stubGlobal("navigator", { wakeLock: { request } });
    return () => vi.unstubAllGlobals();
  });

  it("keeps the screen on until it is told to stop", async () => {
    const stop = keepScreenOn();
    await settle();
    expect(held()).toBe(1);
    stop();
    expect(held()).toBe(0);
  });

  it("lets go of a lock that comes too late", async () => {
    keepScreenOn()();
    await settle();
    expect(locks).toHaveLength(1);
    expect(held()).toBe(0);
  });

  it("asks again when the window is back: the browser lets go while it is hidden", async () => {
    const stop = keepScreenOn();
    await settle();
    doc.hidden = true;
    locks[0]!.released = true;
    doc.dispatchEvent(new Event("visibilitychange"));
    expect(locks).toHaveLength(1);
    doc.hidden = false;
    doc.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(held()).toBe(1);
    stop();
    doc.dispatchEvent(new Event("visibilitychange"));
    await settle();
    expect(held()).toBe(0);
  });

  it("asks again at the next click or key when it is refused without one, and logs that once", async () => {
    const refuse = () => Promise.reject(new DOMException("no gesture", "NotAllowedError"));
    request.mockImplementationOnce(refuse).mockImplementationOnce(refuse);
    vi.mocked(logToFile).mockClear();
    request.mockClear();
    const stop = keepScreenOn();
    await settle();
    doc.dispatchEvent(new Event("pointerdown"));
    await settle();
    expect(held()).toBe(0);
    doc.dispatchEvent(new Event("click"));
    await settle();
    expect(held()).toBe(1);
    expect(logToFile).toHaveBeenCalledTimes(1);
    // Granted: clicks are left alone.
    doc.dispatchEvent(new Event("click"));
    doc.dispatchEvent(new Event("keydown"));
    expect(request).toHaveBeenCalledTimes(3);
    stop();
    expect(held()).toBe(0);
  });

  it("waits for no click once it is stopped, also when the refusal comes later", async () => {
    const refuse = () => Promise.reject(new DOMException("no gesture", "NotAllowedError"));
    request.mockClear();
    request.mockImplementationOnce(refuse).mockImplementationOnce(refuse);
    const stop = keepScreenOn();
    await settle();
    stop();
    keepScreenOn()();
    await settle();
    doc.dispatchEvent(new Event("click"));
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("does without where there are no locks, or none is given", async () => {
    vi.stubGlobal("navigator", {});
    keepScreenOn()();
    vi.stubGlobal("navigator", { wakeLock: { request: () => Promise.reject(new Error("no")) } });
    keepScreenOn()();
    await settle();
    expect(held()).toBe(0);
  });
});

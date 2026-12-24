import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepScreenOn } from "./screenLock";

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

  it("does without where there are no locks, or none is given", async () => {
    vi.stubGlobal("navigator", {});
    keepScreenOn()();
    vi.stubGlobal("navigator", { wakeLock: { request: () => Promise.reject(new Error("no")) } });
    keepScreenOn()();
    await settle();
    expect(held()).toBe(0);
  });
});

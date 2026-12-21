import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHoverPrefetch } from "./prefetchChannel";

describe("createHoverPrefetch", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("prefetches only after the pointer has rested", () => {
    const prefetch = vi.fn();
    createHoverPrefetch(prefetch).enter();
    vi.advanceTimersByTime(399);
    expect(prefetch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(prefetch).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a pointer swept past", () => {
    const prefetch = vi.fn();
    const hover = createHoverPrefetch(prefetch);
    hover.enter();
    vi.advanceTimersByTime(250);
    hover.leave();
    vi.advanceTimersByTime(1_000);
    expect(prefetch).not.toHaveBeenCalled();
  });

  it("counts the rest from the latest enter", () => {
    const prefetch = vi.fn();
    const hover = createHoverPrefetch(prefetch);
    hover.enter();
    vi.advanceTimersByTime(250);
    hover.leave();
    hover.enter();
    vi.advanceTimersByTime(399);
    expect(prefetch).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(prefetch).toHaveBeenCalledTimes(1);
  });
});

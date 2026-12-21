import { afterEach, describe, expect, it, vi } from "vitest";
import { createBatchResolver } from "./batchResolver";

afterEach(() => vi.useRealTimers());

describe("createBatchResolver", () => {
  it("fetches each key once, in batches", async () => {
    vi.useFakeTimers();
    const calls: string[][] = [];
    const resolver = createBatchResolver(
      async (keys) => {
        calls.push(keys);
        return new Map(keys.map((k) => [k, k === "b" ? null : k.toUpperCase()]));
      },
      { batchSize: 2, intervalMs: 100 },
    );
    const resolved: string[] = [];
    resolver.subscribe((keys) => resolved.push(...keys));
    resolver.request("a");
    resolver.request("a");
    resolver.request("b");
    resolver.request("c");
    await vi.runAllTimersAsync();
    expect(calls).toEqual([["a", "b"], ["c"]]);
    expect(resolver.get("a")).toBe("A");
    expect(resolver.get("b")).toBeNull();
    expect(resolved).toEqual(["a", "b", "c"]);
  });

  it("retries keys whose batch failed", async () => {
    vi.useFakeTimers();
    let fail = true;
    const resolver = createBatchResolver(async (keys) => {
      if (fail) throw new Error("offline");
      return new Map(keys.map((k) => [k, 1]));
    });
    resolver.request("a");
    await vi.runAllTimersAsync();
    expect(resolver.get("a")).toBeUndefined();
    fail = false;
    resolver.request("a");
    await vi.runAllTimersAsync();
    expect(resolver.get("a")).toBe(1);
  });
});

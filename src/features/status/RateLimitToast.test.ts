import { describe, expect, it } from "vitest";
import { QueryClient, QueryObserver, type QueryFunction } from "@tanstack/react-query";
import { KickError } from "@/kick/errors";
import { waitOutRateLimit, watchRateLimits, type RateLimitState } from "./rateLimitWaits";

const limited = () => new KickError("rate_limited", "429");

function setup(retry = 2) {
  const client = new QueryClient({ defaultOptions: { queries: { retry, retryDelay: 5 } } });
  const states: RateLimitState[] = [];
  const stop = watchRateLimits(client.getQueryCache(), (s) => {
    if (states.at(-1) !== s) states.push(s);
  });
  return { client, states, stop };
}

/** A query shown on screen (observed) until the returned function is called. */
function show(client: QueryClient, key: string, queryFn: QueryFunction<string>) {
  const observer = new QueryObserver(client, { queryKey: [key], queryFn });
  return observer.subscribe(() => {});
}

const settle = () => new Promise((r) => setTimeout(r, 60));

describe("watchRateLimits", () => {
  it("reports a 429 being retried, then loaded once the retry comes through", async () => {
    const { client, states } = setup();
    let calls = 0;
    show(client, "a", () => {
      calls += 1;
      if (calls === 1) throw limited();
      return "ok";
    });
    await settle();
    expect(states).toEqual(["limited", "loaded"]);
  });

  it("reports gone when the retries run out", async () => {
    const { client, states } = setup(1);
    show(client, "b", () => {
      throw limited();
    });
    await settle();
    expect(states).toEqual(["limited", "gone"]);
  });

  it("stays quiet for other errors", async () => {
    const { client, states } = setup(1);
    show(client, "c", () => {
      throw new KickError("network", "down");
    });
    await settle();
    expect(states).toEqual([]);
  });

  it("ignores a channel switched past: the one shown decides", async () => {
    const { client, states } = setup(3);
    const leave = show(client, "old", () => {
      throw limited();
    });
    await new Promise((r) => setTimeout(r, 2));
    leave();
    let calls = 0;
    show(client, "new", () => {
      calls += 1;
      if (calls === 1) throw limited();
      return "ok";
    });
    await settle();
    expect(states.at(-1)).toBe("loaded");
  });

  it("waits for a 429 outside the cache (chat history) and ticks once it loads", async () => {
    const { states, stop } = setup();
    const done = waitOutRateLimit();
    expect(states).toEqual(["limited"]);
    done(true);
    done(false);
    expect(states).toEqual(["limited", "loaded"]);
    stop();
  });
});

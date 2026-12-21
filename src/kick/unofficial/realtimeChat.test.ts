import { describe, expect, it } from "vitest";
import { isLiveChangeEvent, pickRealtimeApp, StaleFeedWatch } from "./realtimeChat";

describe("pickRealtimeApp", () => {
  const both = {
    data: {
      connections: [
        { provider: "centrifugo", credentials: { url: "wss://realtime.test/ws" } },
        { provider: "pusher", credentials: { app_key: "k", cluster: "us2" } },
      ],
    },
  };

  it("takes Centrifugo when it is allowed and offered", () => {
    expect(pickRealtimeApp(both, true)).toEqual({ provider: "centrifugo", url: "wss://realtime.test/ws" });
  });

  it("skips an entry that was not asked for, so a refused provider can't be handed back", () => {
    expect(pickRealtimeApp(both, false)).toEqual({ provider: "pusher", appKey: "k", cluster: "us2" });
  });

  it("returns null when nothing usable is offered", () => {
    expect(pickRealtimeApp({ data: { connections: [{ provider: "centrifugo", credentials: { url: "wss://x" } }] } }, false)).toBeNull();
    expect(
      pickRealtimeApp({ data: { connections: [{ provider: "centrifugo", credentials: { url: "ws://insecure" } }] } }, true),
    ).toBeNull();
    expect(pickRealtimeApp(undefined, true)).toBeNull();
  });
});

describe("isLiveChangeEvent", () => {
  it("knows Kick's go-live and stream-end events by their exact class names", () => {
    expect(isLiveChangeEvent("App\\Events\\StreamerIsLive")).toBe(true);
    expect(isLiveChangeEvent("App\\Events\\StopStreamBroadcast")).toBe(true);
  });

  it("ignores chat and everything else", () => {
    expect(isLiveChangeEvent("App\\Events\\ChatMessageEvent")).toBe(false);
    expect(isLiveChangeEvent("StreamerIsLive")).toBe(false);
    expect(isLiveChangeEvent("")).toBe(false);
  });
});

describe("StaleFeedWatch", () => {
  it("ignores a PC clock that is off, as long as the delay stays the same", () => {
    const watch = new StaleFeedWatch();
    for (let i = 0; i < 50; i += 1) expect(watch.push(3_450 + (i % 3) * 100)).toBe(false);
  });

  it("fires after three messages in a row that arrive much later than usual", () => {
    const watch = new StaleFeedWatch();
    for (let i = 0; i < 10; i += 1) watch.push(300);
    expect(watch.push(9_000)).toBe(false);
    expect(watch.push(9_500)).toBe(false);
    expect(watch.push(10_000)).toBe(true);
  });

  it("one late message alone is not enough", () => {
    const watch = new StaleFeedWatch();
    for (let i = 0; i < 10; i += 1) watch.push(300);
    expect(watch.push(9_000)).toBe(false);
    expect(watch.push(300)).toBe(false);
    expect(watch.push(9_000)).toBe(false);
  });

  it("does not fire again for a feed that stays slow after reconnecting", () => {
    const watch = new StaleFeedWatch();
    for (let i = 0; i < 10; i += 1) watch.push(300);
    for (let i = 0; i < 3; i += 1) watch.push(9_000);
    for (let i = 0; i < 20; i += 1) expect(watch.push(9_000)).toBe(false);
  });
});

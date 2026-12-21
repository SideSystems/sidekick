import { describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@/kick/types";
import type { PlaybackEngine, PlaybackEvent } from "@/features/player/playbackEngine";
import { engineClock } from "@/features/player/replayClock";
import { followChatReplay } from "./useVodChat";

vi.mock("@/kick/unofficial/chatHistory", () => ({
  // One message a second, in every 5 s slot asked for.
  getChatHistoryAt: vi.fn(async (_channelId: number, slot: number) =>
    [0, 1, 2, 3, 4].map((i) => ({ id: `m${slot + i * 1000}`, createdAt: slot + i * 1000 }) as unknown as ChatMessage),
  ),
}));

/** A live player's engine without a <video> (the native player), as far as the replay uses it. */
function fakeEngine() {
  const listeners = new Map<PlaybackEvent, Set<() => void>>();
  const engine = {
    rate: 1,
    on(event: PlaybackEvent, cb: () => void) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(cb);
      return () => set.delete(cb);
    },
  };
  const fire = (event: PlaybackEvent) => listeners.get(event)?.forEach((cb) => cb());
  return { engine: engine as unknown as PlaybackEngine, fire, count: () => listeners.get("time")?.size ?? 0 };
}

describe("followChatReplay", () => {
  it("replay chat follows the engine clock without a <video>", async () => {
    const { engine, fire, count } = fakeEngine();
    const start = Math.floor((Date.now() - 600_000) / 5_000) * 5_000;
    let wall = start + 2_500;
    const shown: ChatMessage[][] = [];
    const stop = followChatReplay(
      7,
      () => wall,
      engineClock(engine),
      (messages) => shown.push(messages),
    );

    // The slots around the moment arrive: what was said up to it shows, from three slots back.
    await vi.waitFor(() => expect(shown.at(-1)?.at(-1)?.createdAt).toBe(start + 2_000));
    await vi.waitFor(() => expect(shown.at(-1)?.[0]?.createdAt).toBe(start - 15_000));

    // The engine plays on: its "time" moves the replay along.
    wall = start + 4_500;
    fire("time");
    expect(shown.at(-1)!.at(-1)?.createdAt).toBe(start + 4_000);

    stop();
    expect(count()).toBe(0);
  });
});

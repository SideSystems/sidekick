import { describe, expect, it, vi } from "vitest";
import { call } from "@/lib/ipc";
import { feedMissedChat, getChatHistory, historyShareMs, newestAt } from "./chatHistory";

vi.mock("@/lib/ipc", () => ({ call: vi.fn() }));

describe("getChatHistory", () => {
  it("shares a recent answer within maxAge, asks again without it or after a failure", async () => {
    const asked = vi.mocked(call);
    asked.mockResolvedValue({ data: { messages: [] } });
    await getChatHistory(1, 5_000);
    await getChatHistory(1, 5_000);
    expect(asked).toHaveBeenCalledTimes(1);
    await getChatHistory(1);
    expect(asked).toHaveBeenCalledTimes(2);
    asked.mockRejectedValueOnce(new Error("429"));
    await expect(getChatHistory(2, 5_000)).rejects.toThrow();
    await getChatHistory(2, 5_000);
    expect(asked).toHaveBeenCalledTimes(4);
  });
});

describe("feedMissedChat", () => {
  it("flags a history well ahead of the socket", () => {
    expect(feedMissedChat(1_000_000, 1_000_000 + 30_000)).toBe(true);
  });

  it("lets delivery jitter and a quiet chat pass", () => {
    expect(feedMissedChat(1_000_000, 1_000_000 + 4_000)).toBe(false);
    expect(feedMissedChat(1_000_000, 1_000_000)).toBe(false);
    expect(feedMissedChat(1_000_000, 900_000)).toBe(false);
  });

  it("never flags before anything was seen", () => {
    expect(feedMissedChat(0, 1_000_000)).toBe(false);
  });
});

describe("historyShareMs", () => {
  it("shares the opening fetch briefly, and never after a reconnect (the gap it must fill is newer than any cached answer)", () => {
    expect(historyShareMs(true)).toBe(1_500);
    expect(historyShareMs(false)).toBe(0);
  });
});

describe("newestAt", () => {
  it("takes the latest time in any order, 0 for none", () => {
    expect(newestAt([{ createdAt: 5 }, { createdAt: 9 }, { createdAt: 2 }])).toBe(9);
    expect(newestAt([])).toBe(0);
  });
});

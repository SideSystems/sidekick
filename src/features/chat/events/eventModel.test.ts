import { describe, expect, it } from "vitest";
import { toChatEvent } from "@/kick/unofficial/chatPayloads";
import type { ChatMessage } from "@/kick/types";
import { describeEvent } from "./eventModel";

const message = (name: string, payload: unknown): ChatMessage => {
  const event = toChatEvent(name, payload);
  if (event?.type !== "message") throw new Error(`${name} is not a message`);
  return event.message;
};
const resub = (months: number) =>
  message("App\\Events\\ChatMessageEvent", {
    id: `m${months}`,
    type: "celebration",
    content: "hi",
    created_at: "2026-10-08T12:00:00Z",
    sender: { id: 7, username: "fan", identity: { color: null, badges: [] } },
    metadata: { celebration: { type: "subscription_renewed", total_months: months } },
  });
const gift = (count: number, names = Array.from({ length: count }, (_, i) => `V${i}`), extra: object = {}) =>
  message("GiftedSubscriptionsEvent", { gifter_username: "g", gifted_usernames: names, gifted_total: count, gifter_total: 9, ...extra });
const kicks = (amount: number) =>
  message("KicksGifted", {
    sender: { id: 1, username: "f" },
    gift: { gift_id: "flex", name: "Flex", amount },
    gift_transaction_id: `t${amount}`,
  });

describe("describeEvent", () => {
  it("is null for an ordinary message", () => {
    const plain = message("App\\Events\\ChatMessageEvent", {
      id: "1",
      content: "hi",
      created_at: "2026-10-08T12:00:00Z",
      sender: { id: 1, username: "a" },
    });
    expect(describeEvent(plain)).toBeNull();
  });

  it("makes everyday events quiet and long resubs loud", () => {
    expect(describeEvent(message("App\\Events\\SubscriptionEvent", { username: "a", months: 1 }))).toMatchObject({
      level: 0,
      em: "subscribed",
    });
    expect(describeEvent(resub(6))).toMatchObject({ level: 0, big: { value: 6, unit: "months" } });
    expect(describeEvent(resub(12))).toMatchObject({ level: 1, accent: "#ffc933" });
    expect(describeEvent(resub(36))).toMatchObject({ level: 2, accent: "#ff9f43" });
  });

  it("scales gifts and Kicks with their size", () => {
    expect(describeEvent(gift(1))).toMatchObject({ level: 0, post: "to", target: "V0", recipients: [] });
    expect(describeEvent(gift(5))).toMatchObject({ level: 1, big: { value: 5, unit: "subs" } });
    expect(describeEvent(gift(50))).toMatchObject({ level: 2 });
    expect(describeEvent(kicks(99))?.level).toBe(0);
    expect(describeEvent(kicks(100))?.level).toBe(1);
    expect(describeEvent(kicks(5000))?.level).toBe(2);
    expect(describeEvent(kicks(100))?.image).toContain("flex");
  });

  it("lists every person a gift went to, one each", () => {
    const model = describeEvent(gift(50));
    expect(model?.recipients).toHaveLength(50);
    expect(model?.note).toBe("9 gifted in this channel");
  });

  it("shows a later chunk of a big gift as names only", () => {
    const later = gift(1, ["z"], { ui_metadata: { showHeaderMessage: false } });
    expect(describeEvent(later)).toMatchObject({ headline: false, recipients: ["z"], power: 0 });
  });

  it("draws a raid as the biggest event, with its viewers", () => {
    const raid = message("App\\Events\\StreamHostedEvent", { user: { id: 9, username: "R" }, message: { numberOfViewers: 1234 } });
    expect(describeEvent(raid)).toMatchObject({ level: 2, big: { value: 1234, unit: "viewers" } });
    expect(describeEvent(raid)?.mascot?.src).toBeTruthy();
  });

  it("brings a raid one of its pictures, and keeps it for that raid", () => {
    const raids = Array.from({ length: 40 }, () =>
      message("App\\Events\\StreamHostedEvent", { user: { id: 9, username: "R" }, message: { numberOfViewers: 10 } }),
    );
    const sources = new Set(raids.map((raid) => describeEvent(raid)?.mascot?.src));
    expect(sources.size).toBe(5);
    expect(describeEvent(raids[0] as ChatMessage)?.mascot).toEqual(describeEvent(raids[0] as ChatMessage)?.mascot);
  });

  it("keeps a reward quiet and in its own colour", () => {
    const reward = message("RewardRedeemedEvent", { id: "r", reward_title: "Song", username: "a", reward_background_color: "#F8E0A4" });
    expect(describeEvent(reward)).toMatchObject({ level: 0, accent: "#F8E0A4", power: 0 });
  });
});

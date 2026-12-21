import { describe, expect, it } from "vitest";
import type { Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { ChannelStats } from "./channelStats";

const emote = (name: string): Emote => ({
  name,
  url: `https://cdn.7tv.app/${name}`,
  previewUrl: "",
  source: "7tv-channel",
  zeroWidth: false,
  kickId: null,
  locked: false,
});
const words = new Map([
  ["KEKW", emote("KEKW")],
  ["LUL", emote("LUL")],
]);
let id = 0;
const msg = (senderId: number, text: string): ChatMessage => ({
  id: String(++id),
  createdAt: 0,
  sender: { id: senderId, username: `u${senderId}`, color: null, roles: [], badges: [] },
  parts: [{ type: "text", text }],
  replyTo: null,
  deleted: false,
});

describe("ChannelStats", () => {
  it("counts messages, chatters, emotes and the best combo", () => {
    const stats = new ChannelStats(0);
    stats.ingest(msg(1, "hi KEKW KEKW"), words, 1000);
    stats.ingest(msg(2, "LUL"), words, 2000);
    stats.ingest(msg(3, "LUL"), words, 3000);
    stats.ingest(msg(4, "LUL"), words, 4000);
    stats.ingest(msg(1, "ok"), words, 5000);
    const s = stats.snapshot();
    expect(s.messages).toBe(5);
    expect(s.chatters).toBe(4);
    expect(s.emoteUses).toBe(5);
    expect(s.top.map((t) => [t.emote.name, t.count])).toEqual([
      ["LUL", 3],
      ["KEKW", 2],
    ]);
    expect(s.bestCombo?.emote.name).toBe("LUL");
    expect(s.bestCombo?.count).toBe(3);
  });
});

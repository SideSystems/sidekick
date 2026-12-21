import { describe, expect, it } from "vitest";
import type { ChatMessage } from "@/kick/types";
import { replyCounts, threadOf } from "./threads";

const msg = (id: string, replyToId: string | null = null, username = "u"): ChatMessage => ({
  id,
  createdAt: 0,
  sender: { id: 1, username, color: null, roles: [], badges: [] },
  parts: [{ type: "text", text: id }],
  replyTo: replyToId ? { id: replyToId, username: "parent", text: `quote of ${replyToId}` } : null,
  deleted: false,
});

describe("threads", () => {
  const messages = [msg("a"), msg("b", "a"), msg("x"), msg("c", "b"), msg("d", "a"), msg("e", "gone"), msg("f", "e")];

  it("collects replies to replies under the first message", () => {
    const thread = threadOf(messages, "c");
    expect(thread?.rootId).toBe("a");
    expect(thread?.root?.id).toBe("a");
    expect(thread?.replies.map((m) => m.id)).toEqual(["b", "c", "d"]);
  });

  it("quotes the first message when chat no longer holds it", () => {
    const thread = threadOf(messages, "f");
    expect(thread?.rootId).toBe("gone");
    expect(thread?.root).toBeNull();
    expect(thread?.rootQuote).toEqual({ username: "parent", text: "quote of gone" });
    expect(thread?.replies.map((m) => m.id)).toEqual(["e", "f"]);
  });

  it("counts replies per thread", () => {
    const counts = replyCounts(messages);
    expect(counts.get("a")).toBe(3);
    expect(counts.get("gone")).toBe(2);
    expect(counts.has("x")).toBe(false);
  });

  it("survives a reply cycle", () => {
    const thread = threadOf([msg("p", "q"), msg("q", "p")], "p");
    expect(thread?.rootId).toBe("q");
    expect(thread?.replies.map((m) => m.id)).toEqual(["p"]);
  });
});

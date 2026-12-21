import { describe, expect, it } from "vitest";
import { describeShape, parseUserMessages } from "./userMessages";

const page = (messages: unknown[], cursor?: unknown) => ({ data: { messages, ...(cursor === undefined ? {} : { cursor }) } });

describe("parseUserMessages", () => {
  it("reads the messages, their time and their emotes", () => {
    const parsed = parseUserMessages(
      page(
        [
          { id: "m1", content: "hello [emote:37226:KEKW]", created_at: "2026-10-09T12:00:00Z" },
          { id: 2, content: "second", created_at: null },
        ],
        "abc",
      ),
    );
    expect(parsed.messages.map((m) => m.id)).toEqual(["m1", "2"]);
    expect(parsed.messages[0]?.createdAt).toBe(Date.parse("2026-10-09T12:00:00Z"));
    expect(parsed.messages[0]?.parts.map((p) => p.type)).toEqual(["text", "emote"]);
    expect(parsed.messages[1]?.createdAt).toBeNull();
    expect(parsed.cursor).toBe("abc");
    expect(parsed.skipped).toBe(0);
  });

  it("ends when Kick gives no cursor, or the one it started from", () => {
    expect(parseUserMessages(page([])).cursor).toBeNull();
    expect(parseUserMessages(page([], null)).cursor).toBeNull();
    expect(parseUserMessages(page([], "")).cursor).toBeNull();
    expect(parseUserMessages(page([], 0)).cursor).toBeNull();
    expect(parseUserMessages(page([], 120)).cursor).toBe("120");
  });

  it("skips a message it cannot read and counts it", () => {
    const parsed = parseUserMessages(page([{ id: "ok", content: "fine" }, { id: "bad" }, "nope", { content: "no id" }]));
    expect(parsed.messages.map((m) => m.id)).toEqual(["ok"]);
    expect(parsed.skipped).toBe(3);
  });

  it("copes with a shape it was not told about", () => {
    for (const raw of [null, undefined, "x", 5, {}, { data: null }, { data: { messages: "no" } }]) {
      expect(parseUserMessages(raw)).toEqual({ messages: [], cursor: null, skipped: 0 });
    }
  });
});

describe("describeShape", () => {
  it("names the fields and never shows what was said", () => {
    const shape = describeShape(page([{ id: "m1", content: "a secret message", created_at: "x" }], "c"));
    expect(shape).toBe("top=[data] data=[messages,cursor] messages=1 of [id,content,created_at]");
    expect(shape).not.toContain("secret");
    expect(describeShape(null)).toContain("object");
  });
});

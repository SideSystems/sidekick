import { beforeEach, describe, expect, it, vi } from "vitest";
import { twitchGql } from "./gql";
import { getTwitchVodChat } from "./vodChat";

vi.mock("./gql", () => ({ twitchGql: vi.fn() }));

const START = Date.parse("2026-12-24T20:00:00Z");
const ctx = { badge: (key: string) => (key === "subscriber/12" ? { name: "Subscriber", imageUrl: "https://b/sub" } : null) };

const node = (id: string, second: number, extra: object = {}) => ({
  id,
  contentOffsetSeconds: second,
  commenter: { id: "42", login: "anna", displayName: "Anna" },
  message: { userColor: "#FF4500", userBadges: [], fragments: [{ text: id, emote: null }] },
  ...extra,
});

/** Twitch with these messages: a page starts at the first one of the second asked for. */
function twitchHas(nodes: ReturnType<typeof node>[], pageSize: number) {
  vi.mocked(twitchGql).mockImplementation(async (_query, variables) => {
    const from = nodes.filter((n) => n.contentOffsetSeconds >= (variables!.offset as number));
    return {
      data: {
        video: {
          comments: { edges: from.slice(0, pageSize).map((n) => ({ node: n })), pageInfo: { hasNextPage: from.length > pageSize } },
        },
      },
    };
  });
}

const read = (fromSecond: number) => getTwitchVodChat("7", START, START + fromSecond * 1000, 5_000, ctx);
const ids = async (fromSecond: number) => (await read(fromSecond)).map((m) => m.id);
const asked = () => vi.mocked(twitchGql).mock.calls.map(([, variables]) => variables!.offset);

beforeEach(() => {
  vi.mocked(twitchGql).mockReset();
});

describe("getTwitchVodChat", () => {
  it("turns a comment into a chat message at its time in the recording", async () => {
    const message = {
      userColor: "#FF4500",
      userBadges: [
        { setID: "subscriber", version: "12" },
        { setID: "unknown", version: "1" },
      ],
      fragments: [
        { text: "Kappa", emote: { emoteID: "25" } },
        { text: " hi", emote: null },
      ],
    };
    twitchHas([node("m1", 11, { message })], 50);
    expect(await read(10)).toEqual([
      {
        id: "m1",
        createdAt: START + 11_000,
        sender: { id: 42, username: "Anna", color: "#FF4500", roles: [], badges: [{ name: "Subscriber", imageUrl: "https://b/sub" }] },
        parts: [
          { type: "emote", name: "Kappa", url: "https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0" },
          { type: "text", text: " hi" },
        ],
        replyTo: null,
        deleted: false,
      },
    ]);
  });

  it("reads on from the last message's second until the slot is covered, each message once", async () => {
    twitchHas([node("a", 10), node("b", 11), node("c", 11), node("d", 13), node("e", 14), node("f", 15)], 3);
    expect(await ids(10)).toEqual(["a", "b", "c", "d", "e"]);
    expect(asked()).toEqual([10, 11, 13]);
  });

  it("gets past a second with more messages than a page", async () => {
    twitchHas([node("a", 10), node("b", 10), node("c", 10), node("d", 12)], 2);
    expect(await ids(10)).toEqual(["a", "b", "d"]);
  });

  it("starts at zero for a slot that began before the recording, and asks nothing for one that ended before it", async () => {
    twitchHas([node("a", 0), node("b", 3)], 50);
    expect(await ids(-3)).toEqual(["a"]);
    expect(asked()).toEqual([0]);
    expect(await ids(-10)).toEqual([]);
    expect(asked()).toEqual([0]);
  });

  it("leaves out a message whose account is gone", async () => {
    twitchHas([node("a", 10, { commenter: null }), node("b", 10)], 50);
    expect(await ids(10)).toEqual(["b"]);
  });

  it("is empty for a recording without chat, and fails when Twitch refuses, so the slot is asked for again", async () => {
    vi.mocked(twitchGql).mockResolvedValue({ data: { video: { comments: null } } });
    expect(await read(10)).toEqual([]);
    vi.mocked(twitchGql).mockResolvedValue({ errors: [{ message: "service timeout" }], data: { video: { comments: null } } });
    await expect(read(10)).rejects.toThrow("service timeout");
  });
});

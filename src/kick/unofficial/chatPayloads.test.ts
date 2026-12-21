import { describe, expect, it } from "vitest";
import { parseChatHistory, parseContent, parseHistoryPinned, toChatEvent, toRaidTarget } from "./chatPayloads";

// Captured from the live socket on 2026-10-05 (trimmed).
const LIVE_SAMPLE = {
  id: "eb8412e6-3fd4-4527-a5bf-46c730c7f9d2",
  chatroom_id: 101198156,
  content: "gg [emote:5748062:collectiblesErm] wp",
  type: "message",
  created_at: "2026-10-05T11:00:33+00:00",
  sender: {
    id: 9648685,
    username: "Bizasx",
    slug: "bizasx",
    identity: {
      color: "#BC66FF",
      badges: [],
      badges_v2: [
        { name: "level", badge_type: "global", image_url: "https://ext.cdn.kick.com/chat/badges/30.png", selected: true },
        { name: "evil", image_url: "https://evil.example/x.png" },
      ],
    },
  },
  metadata: { message_ref: "1791198032644" },
};

describe("badges", () => {
  const withBadges = (badges_v2: unknown[]) => ({
    ...LIVE_SAMPLE,
    sender: { ...LIVE_SAMPLE.sender, identity: { color: "#BC66FF", badges: [], badges_v2 } },
  });
  it("leaves out a badge the chatter keeps hidden", () => {
    const event = toChatEvent(
      "App\\Events\\ChatMessageEvent",
      withBadges([{ name: "level", image_url: "https://ext.cdn.kick.com/chat/badges/30.png", selected: false }]),
    );
    expect(event?.type === "message" && event.message.sender.badges).toEqual([]);
  });
});

describe("parseContent", () => {
  it("splits emote tokens from text", () => {
    expect(parseContent("hi [emote:1:Wave] there")).toEqual([
      { type: "text", text: "hi " },
      { type: "emote", name: "Wave", url: "https://files.kick.com/emotes/1/fullsize" },
      { type: "text", text: " there" },
    ]);
  });

  it("leaves malformed tokens and markup as plain text", () => {
    expect(parseContent("[emote:abc:x] <img src=x onerror=alert(1)>")).toEqual([
      { type: "text", text: "[emote:abc:x] <img src=x onerror=alert(1)>" },
    ]);
  });
});

describe("toChatEvent", () => {
  it("parses a real ChatMessageEvent", () => {
    const event = toChatEvent("App\\Events\\ChatMessageEvent", LIVE_SAMPLE);
    expect(event?.type).toBe("message");
    if (event?.type !== "message") return;
    expect(event.message.sender).toMatchObject({ username: "Bizasx", color: "#BC66FF" });
    expect(event.message.parts).toHaveLength(3);
    expect(event.message.createdAt).toBe(Date.parse("2026-10-05T11:00:33+00:00"));
  });

  it("drops badges hosted outside Kick and invalid colours", () => {
    const sample = {
      ...LIVE_SAMPLE,
      sender: { ...LIVE_SAMPLE.sender, identity: { ...LIVE_SAMPLE.sender.identity, color: "red;background:url(x)" } },
    };
    const event = toChatEvent("App\\Events\\ChatMessageEvent", sample);
    if (event?.type !== "message") throw new Error("expected message");
    expect(event.message.sender.badges.map((b) => b.name)).toEqual(["level"]);
    expect(event.message.sender.color).toBeNull();
  });

  it("returns null for unknown events and malformed payloads", () => {
    expect(toChatEvent("App\\Events\\SomethingNew", {})).toBeNull();
    expect(toChatEvent("App\\Events\\ChatMessageEvent", { id: 1 })).toBeNull();
  });

  it("parses deletions", () => {
    expect(toChatEvent("App\\Events\\MessageDeletedEvent", { id: "x", message: { id: "m1" } })).toEqual({
      type: "deleted",
      messageId: "m1",
    });
  });
});

describe("parseChatHistory", () => {
  // Trimmed from web.kick.com/api/v1/chat/2436560/history on 2026-10-05 (newest first).
  const sender = (username: string) => ({
    id: 1,
    slug: username.toLowerCase(),
    username,
    identity: { color: "#F2708A", badges: [], badges_v2: [] },
  });
  const history = {
    data: {
      messages: [
        {
          id: "b",
          content: "ok",
          type: "reply",
          metadata: JSON.stringify({
            original_sender: { username: "Dolejsh" },
            original_message: { id: "e6fb73e2-c56a-429b-934f-3091871eac99", content: "!kamaradi" },
          }),
          sender: sender("BotRix"),
          created_at: "2026-10-05T13:58:53Z",
        },
        { id: "a", content: "!spotify", type: "message", metadata: "null", sender: sender("Tomkus2"), created_at: "2026-10-05T13:58:50Z" },
        { id: "broken" },
      ],
      cursor: "1791155787764647",
    },
    message: "OK",
  };

  it("returns messages oldest first, with replies decoded", () => {
    const messages = parseChatHistory(history);
    expect(messages.map((m) => m.id)).toEqual(["a", "b"]);
    expect(messages[1]?.replyTo).toEqual({ id: "e6fb73e2-c56a-429b-934f-3091871eac99", username: "Dolejsh", text: "!kamaradi" });
    expect(messages[0]?.replyTo).toBeNull();
  });

  it("returns nothing for an unexpected shape", () => {
    expect(parseChatHistory({ messages: [] })).toEqual([]);
  });
});

// Shape of web.kick.com/api/v1/chat/{id}/history → data.pinned_message, 2026-10-06 (trimmed).
const PINNED_SAMPLE = {
  message: {
    id: "f34149dd-2a06-42fd-a1a9-d23e23f991a9",
    chat_id: 2436560,
    content: "NOVÉ YT VIDEO - https://youtu.be/x",
    type: "message",
    metadata: '{"message_ref":"1791303639970"}',
    sender: {
      id: 32035687,
      username: "DeeChey",
      identity: { color: "#1475E1", badges: [{ type: "moderator", text: "Moderator" }], badges_v2: [] },
    },
    created_at: "2026-10-06T16:20:40.24945Z",
  },
  pinned_by: { id: 32035687, username: "DeeChey", identity: { color: "#1475E1", badges: [], badges_v2: [] } },
};

describe("pinned messages", () => {
  it("reads the pinned message from history", () => {
    const pinned = parseHistoryPinned({ data: { messages: [], pinned_message: PINNED_SAMPLE } });
    expect(pinned?.message.id).toBe("f34149dd-2a06-42fd-a1a9-d23e23f991a9");
    expect(pinned?.message.sender.roles.map((r) => r.type)).toEqual(["moderator"]);
    expect(pinned?.pinnedBy).toEqual({ username: "DeeChey", color: "#1475E1" });
  });

  it("tells none pinned (null) from a response without the field (undefined)", () => {
    expect(parseHistoryPinned({ data: { messages: [], pinned_message: null } })).toBeNull();
    expect(parseHistoryPinned({ data: { messages: [] } })).toBeUndefined();
  });

  it("maps the pin socket events", () => {
    const created = toChatEvent("App\\Events\\PinnedMessageCreatedEvent", PINNED_SAMPLE);
    expect(created?.type).toBe("pinned");
    expect(toChatEvent("App\\Events\\PinnedMessageDeletedEvent", {})).toEqual({ type: "unpinned" });
    expect(toChatEvent("App\\Events\\PinnedMessageCreatedEvent", { message: "nope" })).toBeNull();
  });
});

describe("subscription notices", () => {
  it("maps a new sub with its message", () => {
    const fresh = toChatEvent("App\\Events\\SubscriptionEvent", { chatroom_id: 1, username: "a", months: 1, custom_message: "hello" });
    expect(fresh?.type === "message" && fresh.message.sub).toEqual({
      kind: "new",
      months: 1,
      recipients: [],
      count: 0,
      total: null,
      header: false,
    });
    expect(fresh?.type === "message" && fresh.message.parts).toEqual([{ type: "text", text: "hello" }]);
  });

  it("leaves a resub to its celebration message, as kick.com does", () => {
    expect(toChatEvent("App\\Events\\SubscriptionEvent", { username: "a", months: 12 })).toBeNull();
    const celebration = toChatEvent("App\\Events\\ChatMessageEvent", {
      id: "m1",
      type: "celebration",
      content: "Thanks!",
      created_at: "2026-10-08T12:00:00Z",
      sender: { id: 7, username: "fan", identity: { color: null, badges: [] } },
      metadata: { celebration: { type: "subscription_renewed", total_months: 12 } },
    });
    expect(celebration?.type === "message" && celebration.message.sub).toMatchObject({ kind: "resub", months: 12 });
    expect(celebration?.type === "message" && celebration.message.sender.username).toBe("fan");
    expect(celebration?.type === "message" && celebration.message.parts).toEqual([{ type: "text", text: "Thanks!" }]);
  });

  it("maps gifted subs, with and without the namespace", () => {
    const payload = {
      gifter_username: "g",
      gifted_usernames: ["x", "y"],
      gifted_total: 2,
      gifter_total: 132,
      ui_metadata: { showHeaderMessage: true },
    };
    for (const name of ["GiftedSubscriptionsEvent", "App\\Events\\GiftedSubscriptionsEvent"]) {
      const event = toChatEvent(name, payload);
      expect(event?.type === "message" && event.message.sub).toEqual({
        kind: "gift",
        months: 1,
        recipients: ["x", "y"],
        count: 2,
        total: 132,
        header: true,
      });
      expect(event?.type === "message" && event.message.sender.username).toBe("g");
    }
  });

  it("shows the gift card only when Kick asks for it (the first chunk of a big gift)", () => {
    const chunk = toChatEvent("GiftedSubscriptionsEvent", {
      gifter_username: "g",
      gifted_usernames: ["z"],
      ui_metadata: { showHeaderMessage: false },
    });
    expect(chunk?.type === "message" && chunk.message.sub?.header).toBe(false);
    expect(chunk?.type === "message" && chunk.message.sub?.count).toBe(1);
  });

  it("gives a gift the card when Kick doesn't say, except for later chunks", () => {
    const single = toChatEvent("GiftedSubscriptionsEvent", { gifter_username: "g", gifted_usernames: ["z"], gifter_total: 5 });
    expect(single?.type === "message" && single.message.sub).toMatchObject({ header: true, total: 5 });
    const first = toChatEvent("GiftedSubscriptionsEvent", {
      gifter_username: "g",
      gifted_usernames: ["a"],
      chunk_details: { chunk_index: 0, total_chunks: 3 },
    });
    expect(first?.type === "message" && first.message.sub?.header).toBe(true);
    const later = toChatEvent("GiftedSubscriptionsEvent", {
      gifter_username: "g",
      gifted_usernames: ["b"],
      chunk_details: { chunk_index: 1, total_chunks: 3 },
    });
    expect(later?.type === "message" && later.message.sub?.header).toBe(false);
  });

  it("ignores malformed payloads", () => {
    expect(toChatEvent("App\\Events\\SubscriptionEvent", { months: 3 })).toBeNull();
    expect(toChatEvent("GiftedSubscriptionsEvent", {})).toBeNull();
  });
});

describe("reward redemptions", () => {
  it("turns RewardRedeemedEvent into a reward row", () => {
    const event = toChatEvent("RewardRedeemedEvent", {
      id: "r1",
      reward_title: "SONG REQUEST",
      username: "NightOwl",
      user_id: 41234567,
      user_input: "https://youtu.be/x",
      reward_background_color: "#F8E0A4",
    });
    expect(event?.type).toBe("message");
    if (event?.type !== "message") return;
    expect(event.message.id).toBe("reward:r1");
    expect(event.message.reward).toEqual({ title: "SONG REQUEST", color: "#F8E0A4" });
    expect(event.message.sender.username).toBe("NightOwl");
  });

  it("drops an unsafe colour and malformed events", () => {
    const event = toChatEvent("RewardRedeemedEvent", { reward_title: "X", username: "a", reward_background_color: "red;}" });
    expect(event?.type === "message" && event.message.reward?.color).toBeNull();
    expect(toChatEvent("RewardRedeemedEvent", { username: "a" })).toBeNull();
  });
});

describe("Kicks gifts", () => {
  const gifted = {
    message: "gg",
    sender: { id: 7, username: "Fan", username_color: "#ff00aa" },
    gift: { gift_id: "full_send", name: "Full Send", amount: 100 },
    gift_transaction_id: "tx-1",
  };

  it("turns a gift into a chat row with its picture and message", () => {
    const event = toChatEvent("KicksGifted", gifted);
    expect(event?.type).toBe("message");
    if (event?.type !== "message") return;
    expect(event.message.id).toBe("kicks:tx-1");
    expect(event.message.sender).toMatchObject({ id: 7, username: "Fan", color: "#ff00aa" });
    expect(event.message.kicks).toMatchObject({ giftId: "full_send", name: "Full Send", amount: 100, transactionId: "tx-1" });
    expect(event.message.kicks?.imageUrl).toContain("full-send");
    expect(event.message.parts).toEqual([{ type: "text", text: "gg" }]);
  });

  it("deletes the row of a withdrawn gift", () => {
    expect(toChatEvent("KicksGiftedDeleted", { gifted_transaction_id: "tx-1" })).toEqual({ type: "deleted", messageId: "kicks:tx-1" });
  });

  it("ignores a gift it cannot read", () => {
    expect(toChatEvent("KicksGifted", { sender: "x" })).toBeNull();
  });
});

describe("Raids", () => {
  const raid = { user: { id: 9, username: "Raider" }, message: { numberOfViewers: 1234 } };

  it("turns an incoming raid into a chat row with the raider and the viewers they bring", () => {
    const event = toChatEvent("App\\Events\\StreamHostedEvent", raid);
    expect(event?.type).toBe("message");
    if (event?.type !== "message") return;
    expect(event.message.sender).toMatchObject({ id: 9, username: "Raider" });
    expect(event.message.raid).toEqual({ viewers: 1234 });
    expect(event.message.parts).toEqual([]);
  });

  it("reads where an outgoing raid goes, as kick.com's dialog does", () => {
    const hosted = {
      id: 1,
      slug: "target-1",
      username: "Target",
      profile_pic: "https://files.kick.com/p.webp",
      category: "Just Chatting",
      viewers_count: 321,
      preview_thumbnail: { src: "https://images.kick.com/t.webp", srcset: "" },
    };
    expect(toRaidTarget({ channel: {}, slug: "target-1", hosted })).toEqual({
      slug: "target-1",
      username: "Target",
      avatar: "https://files.kick.com/p.webp",
      category: "Just Chatting",
      viewers: 321,
      thumbnail: "https://images.kick.com/t.webp",
    });
    expect(toRaidTarget({ hosted: { ...hosted, slug: "../x" } })).toBeNull();
    expect(toRaidTarget({ hosted: { slug: "a", username: "A", preview_thumbnail: null } })).toMatchObject({ thumbnail: null, viewers: 0 });
  });

  it("ignores a raid it cannot read", () => {
    expect(toChatEvent("App\\Events\\StreamHostedEvent", { user: { username: "x" } })).toBeNull();
    expect(toChatEvent("App\\Events\\StreamHostedEvent", { user: { username: "x" }, message: { numberOfViewers: -1 } })).toBeNull();
  });
});

describe("mod actions", () => {
  const user = { id: 5, username: "spammer", slug: "spammer" };
  const mod = { id: 9, username: "Modka", slug: "modka" };

  it("reads a ban, a timeout and their lifting", () => {
    expect(toChatEvent("App\\Events\\UserBannedEvent", { id: "a", user, banned_by: mod, permanent: true })).toEqual({
      type: "user_banned",
      userId: 5,
      action: { id: "mod:a", type: "BannedUserAdded", subject: "spammer", by: "Modka", minutes: null, extra: null },
    });
    const timeout = toChatEvent("App\\Events\\UserBannedEvent", { id: "b", user, banned_by: mod, permanent: false, duration: 10 });
    expect(timeout).toMatchObject({ action: { type: "UserTimeouted", minutes: 10 } });
    const unban = toChatEvent("App\\Events\\UserUnbannedEvent", { id: "c", user, unbanned_by: mod, permanent: true });
    expect(unban).toMatchObject({ type: "user_unbanned", action: { type: "BannedUserDeleted", by: "Modka" } });
    const untimeout = toChatEvent("App\\Events\\UserUnbannedEvent", { id: "d", user, unbanned_by: mod, permanent: false });
    expect(untimeout).toMatchObject({ action: { type: "UserTimeoutLifted" } });
  });

  it("still bans without a notice when the payload leaves out names", () => {
    expect(toChatEvent("App\\Events\\UserBannedEvent", { user: { id: 5 } })).toEqual({ type: "user_banned", userId: 5, action: undefined });
  });
});

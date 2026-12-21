import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatEvent, ChatMessage } from "@/kick/types";
import { applyEvents, ChatBuffer, LIVE_MESSAGE_CAP, mergeHistory, OUTBOX_GRACE_MS } from "./chatBuffer";

function message(id: string, senderId = 1): ChatMessage {
  return {
    id,
    createdAt: 0,
    sender: { id: senderId, username: `user${senderId}`, color: null, roles: [], badges: [] },
    parts: [{ type: "text", text: id }],
    replyTo: null,
    deleted: false,
  };
}

const msg = (id: string, senderId?: number): ChatEvent => ({ type: "message", message: message(id, senderId) });

describe("applyEvents", () => {
  it("appends messages and ignores duplicates from reconnect replays", () => {
    const first = applyEvents([], [msg("a"), msg("b")], 0);
    const second = applyEvents(first.messages, [msg("b"), msg("c")], first.received);
    expect(second.messages.map((m) => m.id)).toEqual(["a", "b", "c"]);
    expect(second.received).toBe(3);
  });

  it("keeps identity of untouched messages when one is deleted", () => {
    const { messages } = applyEvents([], [msg("a"), msg("b")], 0);
    const next = applyEvents(messages, [{ type: "deleted", messageId: "b" }], 2).messages;
    expect(next[0]).toBe(messages[0]);
    expect(next[1]?.deleted).toBe(true);
  });

  it("marks every message of a banned user as deleted", () => {
    const { messages } = applyEvents([], [msg("a", 1), msg("b", 2), msg("c", 1)], 0);
    const next = applyEvents(messages, [{ type: "user_banned", userId: 1 }], 3).messages;
    expect(next.map((m) => m.deleted)).toEqual([true, false, true]);
  });

  it("clears the chat", () => {
    const { messages } = applyEvents([], [msg("a"), { type: "cleared" }, msg("b")], 0);
    expect(messages.map((m) => m.id)).toEqual(["b"]);
  });
});

describe("ChatBuffer", () => {
  afterEach(() => vi.useRealTimers());

  it("batches events into one update per flush", () => {
    vi.useFakeTimers();
    const buffer = new ChatBuffer();
    const listener = vi.fn();
    buffer.subscribe(listener);
    for (let i = 0; i < 50; i += 1) buffer.push(msg(String(i)));
    expect(listener).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(buffer.getSnapshot().messages).toHaveLength(50);
  });

  it("measures how long our own message took to come back, by this computer's clock alone", () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);
    const buffer = new ChatBuffer();
    expect(buffer.getSnapshot().echoMs).toBeNull();
    const own: ChatMessage = { ...message("pending:1"), createdAt: Date.now(), pending: true };
    buffer.addOptimistic(own);
    vi.setSystemTime(10_450);
    // Kick's own timestamp (here far in the past) must not matter.
    buffer.push({ type: "message", message: { ...message("real-1"), createdAt: 1, parts: own.parts, sender: own.sender } });
    vi.runAllTimers();
    expect(buffer.getSnapshot().echoMs).toBeGreaterThanOrEqual(450);
    expect(buffer.getSnapshot().echoMs).toBeLessThan(1_000);
    expect(buffer.getSnapshot().outbox).toHaveLength(0);
  });

  it("caps retained messages while live, and allows more while paused", () => {
    const buffer = new ChatBuffer();
    for (let i = 0; i < LIVE_MESSAGE_CAP + 100; i += 1) buffer.push(msg(String(i)));
    buffer.flush();
    expect(buffer.getSnapshot().messages).toHaveLength(LIVE_MESSAGE_CAP);

    buffer.setPaused(true);
    for (let i = 0; i < 100; i += 1) buffer.push(msg(`p${i}`));
    buffer.flush();
    expect(buffer.getSnapshot().messages).toHaveLength(LIVE_MESSAGE_CAP + 100);

    buffer.setPaused(false);
    expect(buffer.getSnapshot().messages).toHaveLength(LIVE_MESSAGE_CAP);
    buffer.dispose();
  });
});

describe("mergeHistory", () => {
  const at = (id: string, createdAt: number): ChatMessage => ({ ...message(id), createdAt });

  it("inserts history by time and keeps what's already shown", () => {
    const live = [at("c", 30), { ...at("d", 40), deleted: true }];
    const merged = mergeHistory(live, [at("a", 10), at("c", 30), at("b", 20)]);
    expect(merged.map((m) => m.id)).toEqual(["a", "b", "c", "d"]);
    expect(merged[2]).toBe(live[0]);
    expect(merged[3]?.deleted).toBe(true);
  });

  it("keeps the order of each list when a bot's reply is timed before the command it answers", () => {
    const live = [at("c", 30)];
    const merged = mergeHistory(live, [at("command", 20), at("reply", 19), at("command2", 25)]);
    expect(merged.map((m) => m.id)).toEqual(["command", "reply", "command2", "c"]);
  });

  it("returns the same array when nothing is new", () => {
    const live = [at("a", 10)];
    expect(mergeHistory(live, [at("a", 10)])).toBe(live);
  });

  it("doesn't count history as new messages", () => {
    const buffer = new ChatBuffer();
    buffer.addHistory([at("a", 10), at("b", 20)]);
    expect(buffer.getSnapshot()).toMatchObject({ received: 0 });
    expect(buffer.getSnapshot().messages).toHaveLength(2);
  });
});

describe("own messages waiting for Kick's echo", () => {
  afterEach(() => vi.useRealTimers());
  const sender = { id: 1, username: "NightOwl", color: null, roles: [], badges: [] };
  const own = (id: string, text: string) => ({
    id,
    createdAt: 1,
    sender,
    parts: [{ type: "text" as const, text }],
    replyTo: null,
    deleted: false,
  });
  const other = (id: string) => ({ ...own(id, id), sender: { ...sender, id: 2, username: "other" } });

  it("keeps the message out of the chat list while it waits", () => {
    const buffer = new ChatBuffer();
    buffer.addOptimistic(own("pending:1", "gg"));
    expect(buffer.getSnapshot().outbox.map((m) => m.id)).toEqual(["pending:1"]);
    expect(buffer.getSnapshot().outbox[0]?.pending).toBe(true);
    expect(buffer.getSnapshot().messages).toEqual([]);
    expect(buffer.getSnapshot().received).toBe(0);
  });

  it("puts the echo where it really happened, after what arrived while it waited", () => {
    const buffer = new ChatBuffer();
    buffer.push({ type: "message", message: other("a") });
    buffer.flush();
    buffer.addOptimistic(own("pending:2", "gg"));
    buffer.push({ type: "message", message: other("b") });
    buffer.push({ type: "message", message: own("real", "gg") });
    buffer.flush();
    expect(buffer.getSnapshot().messages.map((m) => m.id)).toEqual(["a", "b", "real"]);
    expect(buffer.getSnapshot().outbox).toEqual([]);
    expect(buffer.getSnapshot().received).toBe(3);
  });

  it("does not settle on someone else's message with the same text", () => {
    const buffer = new ChatBuffer();
    buffer.addOptimistic(own("pending:3", "gg"));
    buffer.push({ type: "message", message: { ...other("x"), parts: [{ type: "text", text: "gg" }] } });
    buffer.flush();
    expect(buffer.getSnapshot().outbox).toHaveLength(1);
  });

  it("settles one waiting message per echo when the same text was sent twice", () => {
    const buffer = new ChatBuffer();
    buffer.addOptimistic(own("pending:4", "gg"));
    buffer.addOptimistic(own("pending:5", "gg"));
    buffer.push({ type: "message", message: own("real-1", "gg") });
    buffer.flush();
    expect(buffer.getSnapshot().outbox.map((m) => m.id)).toEqual(["pending:5"]);
  });

  it("gives up on an accepted message whose echo never comes", () => {
    vi.useFakeTimers();
    const buffer = new ChatBuffer();
    buffer.addOptimistic(own("pending:6", "one"));
    buffer.confirmOptimistic("pending:6");
    expect(buffer.getSnapshot().outbox).toHaveLength(1);
    vi.advanceTimersByTime(OUTBOX_GRACE_MS + 1);
    expect(buffer.getSnapshot().outbox).toEqual([]);
  });

  it("takes a refused message back out at once", () => {
    const buffer = new ChatBuffer();
    buffer.addOptimistic(own("pending:7", "one"));
    buffer.discardOptimistic("pending:7");
    expect(buffer.getSnapshot().outbox).toEqual([]);
  });

  it("ignores a confirmation for a message whose echo already came", () => {
    vi.useFakeTimers();
    const buffer = new ChatBuffer();
    buffer.addOptimistic(own("pending:8", "one"));
    buffer.push({ type: "message", message: own("real", "one") });
    buffer.flush();
    const timers = vi.getTimerCount();
    buffer.confirmOptimistic("pending:8");
    expect(vi.getTimerCount()).toBe(timers);
  });
});

describe("moderation events", () => {
  it("tells listeners about bans and unbans, and stops after unsubscribing", () => {
    const buffer = new ChatBuffer();
    const seen: string[] = [];
    const off = buffer.onModeration((e) => seen.push(`${e.type}:${e.userId}`));
    buffer.push({ type: "user_banned", userId: 7 });
    buffer.push({ type: "user_unbanned", userId: 7 });
    off();
    buffer.push({ type: "user_banned", userId: 8 });
    expect(seen).toEqual(["banned:7", "unbanned:7"]);
  });
});

describe("muted accounts", () => {
  it("keeps their messages out, live and from history, and drops what is already shown", () => {
    const buffer = new ChatBuffer();
    buffer.push(msg("a", 1));
    buffer.push(msg("b", 2));
    buffer.flush();
    buffer.setMuted(new Set([2]));
    expect(buffer.getSnapshot().messages.map((m) => m.id)).toEqual(["a"]);
    buffer.push(msg("c", 2));
    buffer.push(msg("d", 1));
    buffer.flush();
    buffer.addHistory([message("e", 2), message("f", 1)]);
    expect(
      buffer
        .getSnapshot()
        .messages.map((m) => m.id)
        .sort(),
    ).toEqual(["a", "d", "f"]);
  });

  it("shows their history again after the account is unmuted", () => {
    const buffer = new ChatBuffer();
    buffer.setMuted(new Set([2]));
    buffer.addHistory([message("e", 2)]);
    expect(buffer.getSnapshot().messages).toHaveLength(0);
    buffer.setMuted(new Set());
    buffer.addHistory([message("e", 2)]);
    expect(buffer.getSnapshot().messages.map((m) => m.id)).toEqual(["e"]);
  });
});

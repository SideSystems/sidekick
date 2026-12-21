import { beforeEach, describe, expect, it, vi } from "vitest";

const call = vi.fn();
vi.mock("@/lib/ipc", () => ({ call: (...args: unknown[]) => call(...args) }));

import { banUser, MAX_TIMEOUT_MINUTES, timeoutUser, unbanUser } from "./official/moderation";
import {
  banByName,
  cancelPrediction,
  clearChat,
  createPoll,
  createPrediction,
  deleteMessage,
  endPoll,
  lockPrediction,
  parseBans,
  pinMessage,
  resolvePrediction,
  unbanByName,
  unpinMessage,
} from "./unofficial/modTools";
import { toChatEvent } from "./unofficial/chatPayloads";

function sent() {
  const [command, args] = call.mock.calls.at(-1) ?? [];
  expect(command).toBe("kick_request");
  return (args as { request: Record<string, unknown> }).request;
}

beforeEach(() => {
  call.mockReset();
  call.mockResolvedValue({});
});

describe("official moderation", () => {
  it("bans, times out and unbans through the public API with the signed-in token", async () => {
    await banUser(11, 22, "spam");
    expect(sent()).toMatchObject({
      api: "official",
      method: "POST",
      path: "/public/v1/moderation/bans",
      auth: "user",
      body: { broadcaster_user_id: 11, user_id: 22, reason: "spam" },
    });

    await banUser(11, 22);
    expect(sent().body).toEqual({ broadcaster_user_id: 11, user_id: 22 });

    await timeoutUser(11, 22, 10);
    expect(sent().body).toEqual({ broadcaster_user_id: 11, user_id: 22, duration: 10 });

    await unbanUser(11, 22);
    expect(sent()).toMatchObject({ method: "DELETE", path: "/public/v1/moderation/bans", body: { broadcaster_user_id: 11, user_id: 22 } });
  });

  it("keeps a timeout inside Kick's range", async () => {
    await timeoutUser(1, 2, 0);
    expect((sent().body as { duration: number }).duration).toBe(1);
    await timeoutUser(1, 2, 999_999);
    expect((sent().body as { duration: number }).duration).toBe(MAX_TIMEOUT_MINUTES);
  });
});

describe("parseBans", () => {
  const entry = (id: number, name: string, ban: Record<string, unknown>) => ({
    banned_user: { id, username: name },
    banned_by: { username: "mod" },
    ban,
  });

  it("reads Kick's ban list, newest first, timeouts with their end", () => {
    const list = parseBans([
      entry(1, "old", { banned_at: "2026-10-01T10:00:00Z", permanent: true, reason: " spam " }),
      entry(2, "new", { banned_at: "2026-10-07T10:00:00Z", expires_at: "2026-10-07T10:10:00Z", permanent: false }),
      { nonsense: true },
    ]);
    expect(list.map((b) => b.username)).toEqual(["new", "old"]);
    expect(list[0]).toMatchObject({
      id: 2,
      permanent: false,
      expiresAt: Date.parse("2026-10-07T10:10:00Z"),
      bannedBy: "mod",
      reason: null,
    });
    expect(list[1]).toMatchObject({ permanent: true, expiresAt: null, reason: "spam" });
  });

  it("accepts the list wrapped in data and survives anything else", () => {
    expect(parseBans({ data: [entry(3, "x", { permanent: true })] })).toHaveLength(1);
    expect(parseBans(null)).toEqual([]);
    expect(parseBans("nope")).toEqual([]);
  });
});

describe("web moderation tools", () => {
  it("deletes a message and clears the chat", async () => {
    await deleteMessage(123, "abc-1");
    expect(sent()).toMatchObject({ api: "web", method: "DELETE", path: "/api/v2/chatrooms/123/messages/abc-1", auth: "user", body: null });
    await clearChat("xqc");
    expect(sent()).toMatchObject({ method: "POST", path: "/api/v2/channels/xqc/chat-commands", body: { command: "clear" } });
  });

  it("bans and times out by name the way kick.com's moderators do", async () => {
    await banByName("xqc", "some_user", { reason: "spam" });
    expect(sent()).toMatchObject({
      api: "web",
      method: "POST",
      path: "/api/v2/channels/xqc/bans",
      auth: "user",
      body: { banned_username: "some_user", permanent: true, reason: "spam" },
    });
    await banByName("xqc", "some_user", { minutes: 10 });
    expect(sent().body).toEqual({ banned_username: "some_user", permanent: false, duration: 10 });
  });

  it("lifts a ban by name the way kick.com does", async () => {
    await unbanByName("xqc", "some_user");
    expect(sent()).toMatchObject({ api: "web", method: "DELETE", path: "/api/v2/channels/xqc/bans/some_user", auth: "user", body: null });
  });

  it("pins a message as Kick sent it, and takes the pin down", async () => {
    const source = { id: "m-1", content: "hello", sender: { id: 5, username: "x" } };
    await pinMessage("xqc", source, 1200);
    expect(sent()).toMatchObject({
      method: "POST",
      path: "/api/v2/channels/xqc/pinned-message",
      auth: "user",
      body: { message: source, duration: 1200 },
    });
    await unpinMessage("xqc");
    expect(sent()).toMatchObject({ method: "DELETE", path: "/api/v2/channels/xqc/pinned-message", body: null });
  });

  it("keeps the message Kick sent next to the parsed one, so it can be pinned", () => {
    const event = toChatEvent("App\\Events\\ChatMessageEvent", {
      id: "m-1",
      content: "hi",
      created_at: "2026-10-07T10:00:00Z",
      sender: { id: 5, username: "x" },
    });
    expect(event).toMatchObject({ type: "message", message: { id: "m-1", source: { id: "m-1", content: "hi" } } });
  });

  it("starts and ends a poll, dropping empty options", async () => {
    await createPoll("xqc", { title: " Which? ", options: ["a", " ", "b "], durationSeconds: 60, resultSeconds: 15 });
    expect(sent()).toMatchObject({
      method: "POST",
      path: "/api/v2/channels/xqc/polls",
      body: { title: "Which?", options: ["a", "b"], duration: 60, result_display_duration: 15 },
    });
    await endPoll("xqc");
    expect(sent()).toMatchObject({ method: "DELETE", path: "/api/v2/channels/xqc/polls" });
  });

  it("runs a prediction from start to finish", async () => {
    await createPrediction("xqc", { title: "Win?", outcomes: [" Yes", "No "], durationSeconds: 120 });
    expect(sent()).toMatchObject({
      method: "POST",
      path: "/api/v2/channels/xqc/predictions",
      body: { title: "Win?", outcomes: ["Yes", "No"], duration: 120 },
    });

    await lockPrediction("xqc", "01P");
    expect(sent()).toMatchObject({ method: "PATCH", path: "/api/v2/channels/xqc/predictions/01P", body: { state: "LOCKED" } });

    await resolvePrediction("xqc", "01P", "7");
    expect(sent().body).toEqual({ state: "RESOLVED", winning_outcome_id: 7 });
    await resolvePrediction("xqc", "01P", "01OUT");
    expect(sent().body).toEqual({ state: "RESOLVED", winning_outcome_id: "01OUT" });

    await cancelPrediction("xqc", "01P");
    expect(sent().body).toEqual({ state: "CANCELLED" });
  });
});

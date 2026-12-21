import { describe, expect, it } from "vitest";
import { parseIrc, toChatMessage } from "./irc";

const PRIVMSG =
  "@badge-info=subscriber/14;badges=subscriber/12,premium/1;color=#FF4500;display-name=Anna\\sB;emotes=25:0-4,12-16/1902:6-10;" +
  "id=abc-1;tmi-sent-ts=1700000000000;user-id=42 :anna!anna@anna.tmi.twitch.tv PRIVMSG #xqc :Kappa Keepo Kappa hi";

describe("parseIrc", () => {
  it("reads tags (unescaped), prefix, command and params with the trailing one", () => {
    const m = parseIrc(PRIVMSG);
    expect(m?.command).toBe("PRIVMSG");
    expect(m?.tags["display-name"]).toBe("Anna B");
    expect(m?.prefix).toBe("anna!anna@anna.tmi.twitch.tv");
    expect(m?.params).toEqual(["#xqc", "Kappa Keepo Kappa hi"]);
  });

  it("reads a PING without tags or prefix", () => {
    expect(parseIrc("PING :tmi.twitch.tv")).toEqual({ tags: {}, prefix: null, command: "PING", params: ["tmi.twitch.tv"] });
  });

  it("is null for an empty line", () => {
    expect(parseIrc("")).toBeNull();
  });
});

describe("toChatMessage", () => {
  it("turns a PRIVMSG into a chat message with its emotes by name", () => {
    const msg = toChatMessage(parseIrc(PRIVMSG)!);
    expect(msg).toMatchObject({
      id: "abc-1",
      login: "anna",
      displayName: "Anna B",
      color: "#FF4500",
      badges: ["subscriber/12", "premium/1"],
      text: "Kappa Keepo Kappa hi",
      action: false,
      sentAt: 1700000000000,
    });
    expect(msg?.emotes).toEqual([
      { id: "25", name: "Kappa" },
      { id: "1902", name: "Keepo" },
    ]);
  });

  it("reads /me actions and counts emote positions in code points", () => {
    const line = "@emotes=25:2-6;id=x;display-name=B :b!b@b PRIVMSG #c :\u0001ACTION 😀 Kappa\u0001";
    const msg = toChatMessage(parseIrc(line)!);
    expect(msg?.action).toBe(true);
    expect(msg?.text).toBe("😀 Kappa");
    expect(msg?.emotes).toEqual([{ id: "25", name: "Kappa" }]);
  });
});

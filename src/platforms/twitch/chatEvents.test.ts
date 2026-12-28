import { describe, expect, it } from "vitest";
import { parseIrc } from "./irc";
import { partsOf, smileysOf, toChatEvents, type EventContext } from "./chatEvents";

const ctx: EventContext = {
  badge: (key) => (key === "subscriber/12" ? { name: "Subscriber", imageUrl: "https://b/sub" } : null),
};
const events = (line: string) => toChatEvents(parseIrc(line)!, ctx);

describe("Twitch IRC to chat events", () => {
  it("turns a message into a chat message with Twitch emotes as emote parts and badges as images", () => {
    const [event] = events(
      "@badges=subscriber/12,premium/1;color=#FF4500;display-name=Anna;emotes=25:0-4;id=m1;tmi-sent-ts=1700000000000;user-id=42 :anna!anna@x PRIVMSG #xqc :Kappa hi",
    );
    expect(event).toMatchObject({
      type: "message",
      message: {
        id: "m1",
        createdAt: 1700000000000,
        sender: {
          id: 42,
          username: "Anna",
          login: "anna",
          color: "#FF4500",
          roles: [],
          badges: [{ name: "Subscriber", imageUrl: "https://b/sub" }],
        },
        parts: [
          { type: "emote", name: "Kappa", url: "https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/1.0" },
          { type: "text", text: " hi" },
        ],
        replyTo: null,
        deleted: false,
      },
    });
  });

  it("reads a reply, without the @name Twitch puts in front of its text", () => {
    const [event] = events(
      "@display-name=Bob;id=m2;user-id=7;reply-parent-msg-id=m1;reply-parent-display-name=Anna;reply-parent-msg-body=Kappa\\shi :bob!bob@x PRIVMSG #xqc :@Anna same",
    );
    expect(event).toMatchObject({
      message: { replyTo: { id: "m1", username: "Anna", text: "Kappa hi" }, parts: [{ type: "text", text: "same" }] },
    });
  });

  it("reads subs, resubs, gifts and raids as their notices", () => {
    const sub = events("@msg-id=sub;display-name=C;user-id=3;id=s1;msg-param-cumulative-months=1 :tmi.twitch.tv USERNOTICE #xqc");
    expect(sub[0]).toMatchObject({ message: { sub: { kind: "new", months: 1 } } });
    const resub = events(
      "@msg-id=resub;display-name=C;user-id=3;id=s2;msg-param-cumulative-months=14 :tmi.twitch.tv USERNOTICE #xqc :still here",
    );
    expect(resub[0]).toMatchObject({ message: { sub: { kind: "resub", months: 14 }, parts: [{ type: "text", text: "still here" }] } });
    const mystery = events(
      "@msg-id=submysterygift;display-name=G;user-id=9;id=s3;msg-param-mass-gift-count=5;msg-param-sender-count=50 :tmi.twitch.tv USERNOTICE #xqc",
    );
    expect(mystery[0]).toMatchObject({ message: { sub: { kind: "gift", count: 5, total: 50, header: true, recipients: [] } } });
    const gift = events(
      "@msg-id=subgift;display-name=G;user-id=9;id=s4;msg-param-recipient-display-name=Lucky;msg-param-sender-count=0 :tmi.twitch.tv USERNOTICE #xqc",
    );
    expect(gift[0]).toMatchObject({ message: { sub: { kind: "gift", count: 1, recipients: ["Lucky"], header: false } } });
    const raid = events("@msg-id=raid;display-name=Raider;user-id=5;id=r1;msg-param-viewerCount=321 :tmi.twitch.tv USERNOTICE #xqc");
    expect(raid[0]).toMatchObject({ message: { raid: { viewers: 321 }, sender: { username: "Raider" } } });
  });

  it("turns deletions, timeouts and a cleared chat into their events", () => {
    expect(events("@target-msg-id=m1 :tmi.twitch.tv CLEARMSG #xqc :Kappa")).toEqual([{ type: "deleted", messageId: "m1" }]);
    expect(events("@target-user-id=42;ban-duration=600 :tmi.twitch.tv CLEARCHAT #xqc :anna")).toEqual([
      { type: "user_banned", userId: 42 },
    ]);
    expect(events(":tmi.twitch.tv CLEARCHAT #xqc")).toEqual([{ type: "cleared" }]);
  });
});

describe("smileysOf", () => {
  it("draws the smileys of our own message, which Twitch does not send back", () => {
    const text = "gg :D :-) <3";
    expect(partsOf(text, smileysOf(text)).map((p) => (p.type === "emote" ? /v2\/(\d+)/.exec(p.url)?.[1] : p.text))).toEqual([
      "gg ",
      "3",
      " ",
      "1",
      " ",
      "9",
    ]);
  });

  it("leaves words and links that only contain a smiley alone", () => {
    expect(smileysOf("https://a.b/c xD:D :Dd")).toEqual([]);
  });
});

import { describe, expect, it, vi } from "vitest";
import { TwitchChatClient, type SocketLike } from "./chatClient";

class FakeSocket implements SocketLike {
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.onclose?.();
  }
  receive(...lines: string[]) {
    this.onmessage?.({ data: lines.join("\r\n") + "\r\n" });
  }
}

const msg = (id: string, text: string, login = "anna") => `@id=${id};display-name=${login} :${login}!${login}@x PRIVMSG #xqc :${text}`;

function setup(auth: { login: string; token: string } | null = null) {
  const sockets: FakeSocket[] = [];
  const onMessages = vi.fn();
  const client = new TwitchChatClient("xqc", {
    onMessages,
    onState: () => undefined,
    auth: async () => auth,
    socket: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    backoffMs: [0],
  });
  client.connect();
  const last = () => onMessages.mock.calls.at(-1)?.[0] as Array<{ id: string; text: string }>;
  return { client, sockets, last };
}

const tick = () => new Promise((r) => setTimeout(r, 5));

describe("TwitchChatClient", () => {
  it("joins anonymously and answers PING", async () => {
    const { sockets } = setup();
    await tick();
    sockets[0]!.onopen?.();
    await tick();
    expect(sockets[0]!.sent.some((l) => /^NICK justinfan\d+$/.test(l))).toBe(true);
    expect(sockets[0]!.sent).toContain("JOIN #xqc");
    sockets[0]!.receive("PING :tmi.twitch.tv");
    expect(sockets[0]!.sent).toContain("PONG :tmi.twitch.tv");
  });

  it("signs in with the token when there is one", async () => {
    const { sockets } = setup({ login: "matysek69", token: "T" });
    await tick();
    sockets[0]!.onopen?.();
    await tick();
    expect(sockets[0]!.sent).toContain("PASS oauth:T");
    expect(sockets[0]!.sent).toContain("NICK matysek69");
  });

  it("sends nothing through a new connection that is not open yet", async () => {
    const { client, sockets } = setup({ login: "matysek69", token: "T" });
    await tick();
    sockets[0]!.onopen?.();
    client.reconnect();
    await tick();
    expect(sockets).toHaveLength(2);
    await expect(client.send("hello")).resolves.toBe(false);
    sockets[1]!.onopen?.();
    await expect(client.send("hello")).resolves.toBe(true);
  });

  it("reconnects on RECONNECT without repeating a message delivered again", async () => {
    const { sockets, last } = setup();
    await tick();
    sockets[0]!.onopen?.();
    sockets[0]!.receive(msg("1", "hello"));
    sockets[0]!.receive(":tmi.twitch.tv RECONNECT");
    await tick();
    expect(sockets).toHaveLength(2);
    sockets[1]!.onopen?.();
    sockets[1]!.receive(msg("1", "hello"), msg("2", "again"));
    expect(last().map((m) => m.id)).toEqual(["1", "2"]);
  });

  it("learns the user's new badges by joining again, on one connection however often it is asked", async () => {
    const { client, sockets } = setup({ login: "anna", token: "T" });
    await tick();
    sockets[0]!.onopen?.();
    sockets[0]!.receive("@badges=premium/1 :tmi.twitch.tv USERSTATE #xqc");
    expect(client.self?.badges).toEqual(["premium/1"]);
    client.reconnect();
    client.reconnect();
    await tick();
    expect(sockets).toHaveLength(2);
    sockets[1]!.onopen?.();
    sockets[1]!.receive("@badges=turbo/1 :tmi.twitch.tv USERSTATE #xqc");
    expect(client.self?.badges).toEqual(["turbo/1"]);
  });

  it("removes a deleted message and a timed-out user's messages", async () => {
    const { sockets, last } = setup();
    await tick();
    sockets[0]!.onopen?.();
    sockets[0]!.receive(msg("1", "a"), msg("2", "b", "bob"), msg("3", "c"));
    sockets[0]!.receive("@target-msg-id=1 :tmi.twitch.tv CLEARMSG #xqc :a");
    expect(last().map((m) => m.id)).toEqual(["2", "3"]);
    sockets[0]!.receive(":tmi.twitch.tv CLEARCHAT #xqc :bob");
    expect(last().map((m) => m.id)).toEqual(["3"]);
  });

  it("after a refused login asks for a token again once, then reads anonymously", async () => {
    const { sockets } = setup({ login: "matysek69", token: "T" });
    for (let i = 0; i < 2; i++) {
      await tick();
      sockets[i]!.onopen?.();
      sockets[i]!.receive(":tmi.twitch.tv NOTICE * :Login authentication failed");
    }
    await tick();
    sockets[2]!.onopen?.();
    expect(sockets[1]!.sent).toContain("PASS oauth:T");
    expect(sockets[2]!.sent.some((l) => l.startsWith("PASS"))).toBe(false);
  });

  it("reports whether a message went out, and sends nothing while reading anonymously", async () => {
    const { client, sockets } = setup();
    await tick();
    sockets[0]!.onopen?.();
    expect(await client.send("ahoj")).toBe(false);
    expect(sockets[0]!.sent.some((l) => l.startsWith("PRIVMSG"))).toBe(false);
  });

  it("sends a reply with Twitch's reply tag and hands every line on raw", async () => {
    const raw: string[] = [];
    const sockets: FakeSocket[] = [];
    const client = new TwitchChatClient("xqc", {
      onMessages: () => undefined,
      onState: () => undefined,
      onIrc: (m) => raw.push(m.command),
      auth: async () => ({ login: "matysek69", token: "T" }),
      socket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
    });
    client.connect();
    await tick();
    sockets[0]!.onopen?.();
    sockets[0]!.receive(msg("1", "hello"));
    expect(await client.send("same", "1")).toBe(true);
    expect(sockets[0]!.sent).toContain("@reply-parent-msg-id=1 PRIVMSG #xqc :same");
    expect(raw).toContain("PRIVMSG");
  });

  it("shows the user's own message, which Twitch does not echo", async () => {
    const { client, sockets, last } = setup({ login: "matysek69", token: "T" });
    await tick();
    sockets[0]!.onopen?.();
    sockets[0]!.receive("@color=#00FF00;display-name=Matysek69;badges=broadcaster/1 :tmi.twitch.tv USERSTATE #xqc");
    await client.send("ahoj");
    expect(sockets[0]!.sent).toContain("PRIVMSG #xqc :ahoj");
    expect(last().at(-1)).toMatchObject({ text: "ahoj", displayName: "Matysek69", color: "#00FF00", badges: ["broadcaster/1"] });
  });
});

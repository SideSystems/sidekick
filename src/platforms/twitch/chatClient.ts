import { call } from "@/lib/ipc";
import { parseIrc, toChatMessage, type IrcMessage, type TwitchChatMessage } from "./irc";

const IRC_URL = "wss://irc-ws.chat.twitch.tv:443";
const MAX_MESSAGES = 300;
const BACKOFF_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

export interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  send(data: string): void;
  close(): void;
}

export type ChatState = "connecting" | "connected" | "reconnecting";

interface Options {
  onMessages(messages: readonly TwitchChatMessage[]): void;
  onState(state: ChatState): void;
  /** Every line as it came, for a consumer that builds its own view of the chat (the app's chat buffer). */
  onIrc?(message: IrcMessage): void;
  /** The signed-in user for writing; null reads anonymously. */
  auth?: () => Promise<{ login: string; token: string } | null>;
  socket?: () => SocketLike;
  backoffMs?: readonly number[];
}

const twitchChatAuth = () => call<{ login: string; token: string } | null>("twitch_chat_token").catch(() => null);

/** One channel's Twitch chat: reads anonymously, writes when signed in, reconnects on its own. */
export class TwitchChatClient {
  private socket: SocketLike | null = null;
  private messages: TwitchChatMessage[] = [];
  private readonly seen = new Set<string>();
  private closed = false;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private me: { login: string; displayName: string; color: string | null; badges: string[] } | null = null;
  private localId = 0;
  private authFailures = 0;
  /** Counts connection attempts: one overtaken by a newer attempt while it waited for the token gives up. */
  private attempt = 0;

  constructor(
    readonly channel: string,
    private readonly options: Options,
  ) {}

  /** Who the user is in this chat (from Twitch's USERSTATE), while signed in. */
  get self(): { login: string; displayName: string; color: string | null; badges: string[] } | null {
    return this.me;
  }

  /** The user changed their colour; Twitch itself tells only with their next message. */
  setColor(color: string): void {
    if (this.me) this.me = { ...this.me, color };
  }

  get canSend(): boolean {
    return this.me !== null;
  }

  connect(): void {
    this.closed = false;
    void this.open();
  }

  /** Joins again: Twitch then says who the user is in this chat now, such as after they chose other badges. */
  reconnect(): void {
    this.close();
    this.connect();
  }

  close(): void {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  /** False when nothing went out (signed out, reading anonymously, or not connected), so the caller keeps the text. */
  async send(text: string, replyTo?: string): Promise<boolean> {
    const body = text.replace(/[\r\n]+/g, " ").trim();
    if (!body || !this.me || !this.socket) return false;
    const tag = replyTo && /^[\w-]+$/.test(replyTo) ? `@reply-parent-msg-id=${replyTo} ` : "";
    this.socket.send(`${tag}PRIVMSG #${this.channel} :${body}`);
    // Twitch does not echo a client's own PRIVMSG; show it as USERSTATE described us.
    const { login, displayName, color, badges } = this.me;
    this.push({
      id: `local-${++this.localId}`,
      login,
      displayName,
      color,
      badges,
      text: body,
      emotes: [],
      action: false,
      sentAt: Date.now(),
    });
    return true;
  }

  private async open(): Promise<void> {
    const attempt = ++this.attempt;
    this.options.onState(this.failures === 0 ? "connecting" : "reconnecting");
    // Twitch refused the login twice (a fresh token was asked for after the first): read anonymously rather than loop.
    const auth = this.authFailures >= 2 ? null : await (this.options.auth ?? twitchChatAuth)();
    if (this.closed || attempt !== this.attempt) return;
    const socket = this.options.socket?.() ?? (new WebSocket(IRC_URL) as unknown as SocketLike);
    this.socket = socket;
    // Until this socket is open nothing can be sent through it.
    this.me = null;
    socket.onopen = () => {
      socket.send("CAP REQ :twitch.tv/tags twitch.tv/commands");
      if (auth) {
        socket.send(`PASS oauth:${auth.token}`);
        socket.send(`NICK ${auth.login}`);
      } else {
        socket.send(`NICK justinfan${10_000 + Math.floor(Math.random() * 80_000)}`);
      }
      socket.send(`JOIN #${this.channel}`);
      if (auth) this.me = { login: auth.login, displayName: auth.login, color: null, badges: [] };
    };
    socket.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      for (const line of event.data.split("\r\n")) {
        const m = parseIrc(line);
        if (!m) continue;
        this.options.onIrc?.(m);
        this.handle(socket, m);
      }
    };
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.retry();
    };
  }

  private retry(): void {
    if (this.closed) return;
    const steps = this.options.backoffMs ?? BACKOFF_MS;
    const delay = steps[Math.min(this.failures, steps.length - 1)];
    this.failures += 1;
    this.options.onState("reconnecting");
    this.timer = setTimeout(() => void this.open(), delay);
  }

  private handle(socket: SocketLike, m: IrcMessage): void {
    switch (m.command) {
      case "PING":
        socket.send(`PONG :${m.params[0] ?? "tmi.twitch.tv"}`);
        return;
      case "RECONNECT":
        this.socket = null;
        socket.onclose = null;
        socket.close();
        this.retry();
        return;
      case "ROOMSTATE":
        this.failures = 0;
        this.options.onState("connected");
        return;
      case "USERSTATE":
      case "GLOBALUSERSTATE":
        if (this.me) {
          this.me = {
            ...this.me,
            displayName: m.tags["display-name"] || this.me.displayName,
            color: m.tags.color || this.me.color,
            badges: m.tags.badges ? m.tags.badges.split(",").filter(Boolean) : this.me.badges,
          };
        }
        return;
      case "CLEARMSG":
        this.replace(this.messages.filter((x) => x.id !== m.tags["target-msg-id"]));
        return;
      case "CLEARCHAT": {
        const who = m.params[1]?.toLowerCase();
        this.replace(who ? this.messages.filter((x) => x.login !== who) : []);
        return;
      }
      case "NOTICE": {
        const text = m.params[1];
        if (text && /authentication failed|improperly formatted auth/i.test(text)) {
          this.authFailures += 1;
          this.socket = null;
          socket.onclose = null;
          socket.close();
          this.retry();
          return;
        }
        if (text)
          this.push({
            id: `notice-${++this.localId}`,
            login: "",
            displayName: "",
            color: null,
            badges: [],
            text,
            emotes: [],
            action: false,
            sentAt: Date.now(),
            system: true,
          });
        return;
      }
      case "PRIVMSG": {
        const message = toChatMessage(m);
        if (message) this.push(message);
        return;
      }
    }
  }

  private push(message: TwitchChatMessage): void {
    if (this.seen.has(message.id)) return;
    this.seen.add(message.id);
    const next = [...this.messages, message];
    this.replace(next.length > MAX_MESSAGES ? next.slice(next.length - MAX_MESSAGES) : next);
    if (this.seen.size > MAX_MESSAGES * 4) {
      this.seen.clear();
      for (const kept of this.messages) this.seen.add(kept.id);
    }
  }

  private replace(messages: TwitchChatMessage[]): void {
    this.messages = messages;
    this.options.onMessages(messages);
  }
}

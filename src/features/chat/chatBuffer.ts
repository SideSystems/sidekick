import type { ChatEvent, ChatMessage, ChatPoll, ChatPrediction, ChatStatus, ModAction, PinnedMessage } from "@/kick/types";
import { partsToText } from "@/kick/unofficial/chatPayloads";
import { addToBet } from "@/kick/unofficial/prediction";

/** Ids of our own messages while they wait for Kick to echo them back. */
const OPTIMISTIC_PREFIX = "pending:";
let optimisticCounter = 0;

export function newOptimisticId(): string {
  return `${OPTIMISTIC_PREFIX}${++optimisticCounter}`;
}

/** How long a message Kick accepted waits for its echo before it is given up on (Kick may drop it silently, say a filtered one). */
export const OUTBOX_GRACE_MS = 8_000;

/** The echo of a message of ours that waits in the outbox: same sender, same text. */
function isEchoOf(optimistic: ChatMessage, real: ChatMessage): boolean {
  return (
    optimistic.sender.username.toLowerCase() === real.sender.username.toLowerCase() &&
    partsToText(optimistic.parts).trim() === partsToText(real.parts).trim()
  );
}

/** Messages kept while following the live edge. Bounded DOM = constant cost for hours. */
export const LIVE_MESSAGE_CAP = 250;
/** Messages kept while the user is scrolled up reading, so history isn't yanked away. */
export const PAUSED_MESSAGE_CAP = 1_500;
/** Socket events are applied in batches: fast chats cost ~12 renders/s, not one per message. */
const FLUSH_INTERVAL_MS = 80;

export interface ModerationEvent {
  type: "banned" | "unbanned";
  userId: number;
}

export interface ChatSnapshot {
  messages: readonly ChatMessage[];
  /** Our own messages that Kick has not echoed back yet: drawn under the newest message, but not part of the chat until they arrive. */
  outbox: readonly ChatMessage[];
  status: ChatStatus;
  retryAt: number | null;
  /** Monotonic count of messages received; used for the "N new messages" pill. */
  received: number;
  pinned: PinnedMessage | null;
  /** The running (or just ended) poll. */
  poll: ChatPoll | null;
  /** The running (or just settled) prediction. */
  prediction: ChatPrediction | null;
  /** How long our last message took to reach Kick and come back as its echo, in ms. Both times are this computer's, so its clock does not matter. */
  echoMs: number | null;
}

/**
 * External store for one chatroom, read via `useSyncExternalStore`. Lives
 * outside React so socket traffic never re-renders anything but the chat list.
 */
export class ChatBuffer {
  private snapshot: ChatSnapshot = {
    messages: [],
    outbox: [],
    status: "connecting",
    retryAt: null,
    received: 0,
    pinned: null,
    poll: null,
    prediction: null,
    echoMs: null,
  };
  private pending: ChatEvent[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  private paused = false;
  /** Accounts the viewer muted: their messages never get into the list. */
  private muted: ReadonlySet<number> = new Set();
  /** Timers that give up on an accepted message whose echo never came, by message id. */
  private outboxTimers = new Map<string, ReturnType<typeof setTimeout>>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): ChatSnapshot => this.snapshot;

  private moderationListeners = new Set<(event: ModerationEvent) => void>();

  /** Bans and unbans as they arrive, so the composer can lock or open at once. */
  readonly onModeration = (listener: (event: ModerationEvent) => void): (() => void) => {
    this.moderationListeners.add(listener);
    return () => this.moderationListeners.delete(listener);
  };

  /** Sets the muted accounts and drops what they already said. Unmuting does not bring it back; fetch the history again. */
  setMuted(ids: ReadonlySet<number>): void {
    this.muted = ids;
    if (ids.size === 0) return;
    this.flush();
    const messages = this.snapshot.messages.filter((m) => !ids.has(m.sender.id));
    if (messages.length !== this.snapshot.messages.length) this.update({ ...this.snapshot, messages });
  }

  push(event: ChatEvent): void {
    if (event.type === "message" && this.muted.has(event.message.sender.id)) return;
    if (event.type === "user_banned" || event.type === "user_unbanned") {
      const moderation: ModerationEvent = { type: event.type === "user_banned" ? "banned" : "unbanned", userId: event.userId };
      for (const listener of this.moderationListeners) listener(moderation);
      if (event.action) this.push({ type: "message", message: modActionMessage(event.action) });
    }
    // Polls change often but are one small object: apply at once.
    if (event.type === "poll") {
      this.setPoll(mergeOwnVote(this.snapshot.poll, event.poll));
      return;
    }
    if (event.type === "prediction") {
      this.setPrediction(mergePrediction(this.snapshot.prediction, event.prediction, event.created));
      return;
    }
    // Pins are rare: apply at once instead of batching with messages.
    if (event.type === "pinned" || event.type === "unpinned") {
      this.setPinned(event.type === "pinned" ? event.pin : null);
      return;
    }
    this.pending.push(event);
    // Guard against unbounded growth if flushing is ever starved.
    if (this.pending.length > PAUSED_MESSAGE_CAP) this.pending.splice(0, this.pending.length - PAUSED_MESSAGE_CAP);
    this.flushTimer ??= setTimeout(this.flush, FLUSH_INTERVAL_MS);
  }

  /**
   * Adds messages fetched from the history API: on opening, and after a
   * reconnect to fill the gap. They don't count as new (no "N new" pill).
   */
  addHistory(history: readonly ChatMessage[]): void {
    const heard = this.muted.size === 0 ? history : history.filter((m) => !this.muted.has(m.sender.id));
    if (heard.length === 0) return;
    this.flush();
    const messages = mergeHistory(this.snapshot.messages, heard);
    if (messages === this.snapshot.messages) return;
    // A message of ours that the socket missed shows up here: settle its outbox entry so it does not draw twice.
    const { outbox, settled } = settleOutbox(
      this.snapshot.outbox,
      heard.filter((m) => !this.snapshot.messages.some((c) => c.id === m.id)).map((message) => ({ type: "message", message }) as ChatEvent),
    );
    for (const id of settled) this.clearOutboxTimer(id);
    this.update({ ...this.snapshot, messages: trim(messages, this.paused ? PAUSED_MESSAGE_CAP : LIVE_MESSAGE_CAP), outbox });
  }

  /**
   * Holds our own message apart until Kick echoes it back: it is drawn under the newest message, and stays there while
   * others write. It is not in the chat list yet, so the echo lands in its real place, after what came before it.
   */
  addOptimistic(message: ChatMessage): void {
    this.flush();
    this.update({ ...this.snapshot, outbox: [...this.snapshot.outbox, { ...message, pending: true }] });
  }

  /** Kick accepted the message: it still waits for its echo, but not for ever. */
  confirmOptimistic(id: string): void {
    if (!this.snapshot.outbox.some((m) => m.id === id)) return;
    clearTimeout(this.outboxTimers.get(id));
    this.update({ ...this.snapshot, outbox: this.snapshot.outbox.map((m) => (m.id === id ? { ...m, accepted: true } : m)) });
    this.outboxTimers.set(
      id,
      setTimeout(() => {
        // Look in the history first, so the message does not blink out and back in.
        if (!this.onEchoLost) return this.discardOptimistic(id);
        void this.onEchoLost().finally(() => this.discardOptimistic(id));
      }, OUTBOX_GRACE_MS),
    );
  }

  /** Set by the owner of the socket: Kick took a message but its echo never came, so the socket may be deaf and the message is in the history. */
  onEchoLost: (() => Promise<unknown>) | undefined;

  /** Kick refused the message (or never echoed it): take it back out. */
  discardOptimistic(id: string): void {
    this.clearOutboxTimer(id);
    const outbox = this.snapshot.outbox.filter((m) => m.id !== id);
    if (outbox.length !== this.snapshot.outbox.length) this.update({ ...this.snapshot, outbox });
  }

  private clearOutboxTimer(id: string): void {
    clearTimeout(this.outboxTimers.get(id));
    this.outboxTimers.delete(id);
  }

  setPoll(poll: ChatPoll | null): void {
    if (poll === this.snapshot.poll) return;
    this.update({ ...this.snapshot, poll });
  }

  setPrediction(prediction: ChatPrediction | null): void {
    if (prediction === this.snapshot.prediction) return;
    this.update({ ...this.snapshot, prediction });
  }

  setPinned(pinned: PinnedMessage | null): void {
    if (pinned?.message.id === this.snapshot.pinned?.message.id && (pinned === null) === (this.snapshot.pinned === null)) return;
    this.update({ ...this.snapshot, pinned });
  }

  /** The round trip to the chat server in ms, as last timed. Kept apart from the snapshot: it changes every ten seconds and the chat list should not redraw for it. */
  private ping: number | null = null;
  private pingListeners = new Set<() => void>();

  readonly subscribePing = (listener: () => void): (() => void) => {
    this.pingListeners.add(listener);
    return () => this.pingListeners.delete(listener);
  };

  readonly getPing = (): number | null => this.ping;

  setPing(ms: number): void {
    this.ping = ms;
    for (const listener of this.pingListeners) listener();
  }

  setStatus(status: ChatStatus, retryAt?: number): void {
    this.update({ ...this.snapshot, status, retryAt: retryAt ?? null });
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!paused) this.update({ ...this.snapshot, messages: trim(this.snapshot.messages, LIVE_MESSAGE_CAP) });
  }

  /** Stops pending work. Subscribers unsubscribe themselves via React. */
  dispose(): void {
    clearTimeout(this.flushTimer);
    this.flushTimer = undefined;
    this.pending = [];
    for (const timer of this.outboxTimers.values()) clearTimeout(timer);
    this.outboxTimers.clear();
  }

  /** Exposed for tests; normally driven by the timer. */
  readonly flush = (): void => {
    this.flushTimer = undefined;
    if (this.pending.length === 0) return;
    const events = this.pending;
    this.pending = [];
    const { messages, received } = applyEvents(this.snapshot.messages, events, this.snapshot.received);
    const { outbox, settled } = settleOutbox(this.snapshot.outbox, events);
    for (const id of settled) this.clearOutboxTimer(id);
    const echoed = this.snapshot.outbox.filter((m) => settled.includes(m.id)).at(-1);
    const echoMs = echoed ? Math.max(0, Date.now() - echoed.createdAt) : this.snapshot.echoMs;
    this.update({
      ...this.snapshot,
      messages: trim(messages, this.paused ? PAUSED_MESSAGE_CAP : LIVE_MESSAGE_CAP),
      received,
      outbox,
      echoMs,
    });
  };

  private update(next: ChatSnapshot): void {
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }
}

/**
 * Inserts history messages by time, skipping ones already shown. Existing
 * messages keep their identity and their deleted state. Each list keeps its own order, only the two are woven together by time:
 * the times of a bot's reply and the command it answers can be the wrong way round, and the order Kick sent them in is the right one.
 * Returns `current` itself when nothing is new.
 */
export function mergeHistory(current: readonly ChatMessage[], history: readonly ChatMessage[]): readonly ChatMessage[] {
  const seen = new Set(current.map((m) => m.id));
  const fresh = history.filter((m) => !seen.has(m.id));
  if (fresh.length === 0) return current;
  // Equal times: history first.
  const merged: ChatMessage[] = [];
  let i = 0;
  let j = 0;
  while (i < fresh.length && j < current.length) {
    merged.push(((fresh[i] as ChatMessage).createdAt <= (current[j] as ChatMessage).createdAt ? fresh[i++] : current[j++]) as ChatMessage);
  }
  return merged.concat(fresh.slice(i), current.slice(j));
}

/**
 * The realtime poll event doesn't know how this viewer voted; keep what we know
 * while it is still the same poll.
 */
export function mergeOwnVote(current: ChatPoll | null, incoming: ChatPoll | null): ChatPoll | null {
  if (!incoming || !current || current.title !== incoming.title || !current.hasVoted || incoming.hasVoted) return incoming;
  return { ...incoming, hasVoted: true, votedOptionId: current.votedOptionId };
}

/**
 * A realtime prediction update doesn't carry the viewer's bet: keep ours while it is the
 * same prediction (a created one is new, with no bet). Seeing one end starts the
 * time its result stays on screen.
 */
export function mergePrediction(
  current: ChatPrediction | null,
  incoming: ChatPrediction,
  created: boolean,
  now: number = Date.now(),
): ChatPrediction {
  const same = current !== null && current.id === incoming.id && !created;
  const settled = incoming.state === "RESOLVED" || incoming.state === "CANCELLED";
  return {
    ...incoming,
    // An update without the top bets (a realtime event may not carry them) keeps the ones we have.
    outcomes: same
      ? incoming.outcomes.map((o) => (o.topUsers ? o : { ...o, topUsers: current.outcomes.find((c) => c.id === o.id)?.topUsers }))
      : incoming.outcomes,
    userVote: incoming.userVote ?? (same ? current.userVote : null),
    settledAt: settled ? (same && current.settledAt !== null ? current.settledAt : now) : null,
  };
}

type Vote = ChatPrediction["userVote"];

/** `known` when it is the higher bet on the same outcome, else `vote`: a bet only grows, so the lower one is older. */
function higherVote(known: Vote, vote: Vote): Vote {
  return known && (!vote || (known.outcomeId === vote.outcomeId && known.amount > vote.amount)) ? known : vote;
}

/**
 * A read of the prediction that began when the viewer's bet was `voteAtStart`. If the bet changed since then, by placing one or by
 * another read, the two may have been answered in either order: the higher one counts.
 */
export function mergeRead(current: ChatPrediction, read: ChatPrediction, voteAtStart: Vote): ChatPrediction {
  return mergePrediction(
    current,
    current.userVote === voteAtStart ? read : { ...read, userVote: higherVote(current.userVote, read.userVote) },
    false,
  );
}

/**
 * The prediction after a bet went through. `asked` is the prediction the bet was made on, `updated` Kick's answer when it sends one.
 * What the buffer learnt meanwhile wins: betting that has closed stays closed, a bet read
 * since then that is already higher stays, and a newer prediction is left alone.
 */
export function mergeBet(
  current: ChatPrediction | null,
  asked: ChatPrediction,
  updated: ChatPrediction | null,
  outcomeId: string,
  amount: number,
): ChatPrediction {
  const latest = current ?? asked;
  if (latest.id !== asked.id) return latest;
  const placed = updated?.userVote ?? addToBet(asked.userVote, outcomeId, amount);
  const userVote = higherVote(latest.userVote, placed);
  const base = updated?.id === latest.id && latest.state === "ACTIVE" ? mergePrediction(latest, updated, false) : latest;
  return { ...base, userVote };
}

/** Who bet on which side, by user id, while betting is open or locked: Kick's biggest bets on each outcome, and the viewer's own. */
export interface PredictionPick {
  /** 0 or 1: the outcome's place, which gives its number and colour. */
  index: number;
  title: string;
  amount: number;
}

export function predictionPicks(prediction: ChatPrediction | null, myId: number | null): ReadonlyMap<number, PredictionPick> {
  const picks = new Map<number, PredictionPick>();
  if (!prediction || (prediction.state !== "ACTIVE" && prediction.state !== "LOCKED")) return picks;
  prediction.outcomes.slice(0, 2).forEach((outcome, index) => {
    for (const user of outcome.topUsers ?? []) picks.set(user.id, { index, title: outcome.title, amount: user.amount });
    if (myId !== null && prediction.userVote?.outcomeId === outcome.id)
      picks.set(myId, { index, title: outcome.title, amount: prediction.userVote.amount });
  });
  return picks;
}

/**
 * Takes out of the outbox the messages that Kick has now echoed (one echo settles one waiting message), and says which.
 * Returns the outbox itself when nothing was echoed.
 */
export function settleOutbox(
  outbox: readonly ChatMessage[],
  events: readonly ChatEvent[],
): { outbox: readonly ChatMessage[]; settled: string[] } {
  if (outbox.length === 0) return { outbox, settled: [] };
  const waiting = outbox.slice();
  const settled: string[] = [];
  for (const event of events) {
    if (event.type !== "message") continue;
    const at = waiting.findIndex((m) => isEchoOf(m, event.message));
    if (at === -1) continue;
    settled.push((waiting[at] as ChatMessage).id);
    waiting.splice(at, 1);
  }
  return settled.length === 0 ? { outbox, settled } : { outbox: waiting, settled };
}

function trim(messages: readonly ChatMessage[], cap: number): readonly ChatMessage[] {
  return messages.length > cap ? messages.slice(messages.length - cap) : messages;
}

/**
 * Applies a batch immutably. Unchanged messages keep their identity so memoized
 * rows skip re-rendering.
 */
/** The chat row of a ban, timeout or their lifting (the list shows it to moderators only). */
export function modActionMessage(action: ModAction, at = Date.now()): ChatMessage {
  return {
    id: action.id,
    createdAt: at,
    sender: { id: 0, username: action.by ?? "Kick", color: null, roles: [], badges: [] },
    parts: [],
    replyTo: null,
    deleted: false,
    modAction: action,
  };
}

export function applyEvents(
  current: readonly ChatMessage[],
  events: readonly ChatEvent[],
  received: number,
): { messages: ChatMessage[]; received: number } {
  let messages = current.slice();
  const seen = new Set<string>();
  for (const message of messages) seen.add(message.id);

  for (const event of events) {
    switch (event.type) {
      case "message":
        // Reconnects can replay recent messages; never show one twice.
        if (seen.has(event.message.id)) break;
        seen.add(event.message.id);
        messages.push(event.message);
        received += 1;
        break;
      case "deleted":
        messages = messages.map((m) => (m.id === event.messageId && !m.deleted ? { ...m, deleted: true } : m));
        break;
      case "user_banned":
        messages = messages.map((m) => (m.sender.id === event.userId && !m.deleted ? { ...m, deleted: true } : m));
        break;
      case "poll":
      case "prediction":
      case "user_unbanned":
        break; // Only the composer cares (see ChatBuffer.onModeration).
      case "cleared":
        messages = [];
        break;
      case "pinned":
      case "unpinned":
        break; // Handled in ChatBuffer.push.
    }
  }
  return { messages, received };
}

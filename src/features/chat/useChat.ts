import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { feedMissedChat, getChatHistory, historyShareMs, newestAt } from "@/kick/unofficial/chatHistory";
import { KickError } from "@/kick/errors";
import { getPoll } from "@/kick/unofficial/poll";
import { getPrediction } from "@/kick/unofficial/prediction";
import { connectKickChat } from "@/kick/unofficial/realtimeChat";
import { applyGoalEvent, type ChannelGoal } from "@/kick/unofficial/goals";
import { logToFile } from "@/lib/logger";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { offerRaid } from "@/features/channel/RaidPrompt";
import { ChatBuffer, mergePrediction } from "./chatBuffer";
import { mutedIdsKey, useMutedUsers } from "./mutedUsers";
import { waitOutRateLimit } from "@/features/status/rateLimitWaits";

/**
 * Keeps exactly one socket open for the channel's chatroom while mounted.
 * Refetching channel data doesn't reconnect: the effect depends on the ids only.
 * Each time the socket connects, recent history is merged in — chat opens
 * with context, and a reconnect fills what was missed.
 */
/** After a sub, resub or gift the channel is fetched again for the new count; a burst of gifts counts as one. */
const SUBS_REFRESH_DELAY_MS = 4_000;
/** The history is tried this many times when Kick is briefly refusing; the waits double from the first one. */
const HISTORY_ATTEMPTS = 4;
const HISTORY_RETRY_MS = 1_500;
const HISTORY_RETRY_MAX_MS = 10_000;
const HISTORY_LIMIT_RETRY_MAX_MS = 32_000;
/** While Kick answers 429, the history keeps trying this long before it is let go. */
const HISTORY_LIMIT_WAIT_MS = 120_000;
/** How long a chat must stay open before its history is asked: switching past a channel costs no request. */
const HISTORY_SETTLE_MS = 300;
/** Coming back to a channel this soon after leaving it shows the history fetched then, instead of asking Kick again. */
const HISTORY_RETURN_MS = 5_000;
/** A socket can stay up and answer pings while its chat stops coming. After this long without a live message, the history is asked. */
const QUIET_CHECK_MS = 45_000;
/** How often a running prediction is read again for its biggest bets. */
const PREDICTION_POLL_MS = 15_000;

/** `enabled` false opens nothing: another part of the app already holds this chat's socket and hands its buffer on. */
export function useChat(slug: string, enabled = true) {
  const queryClient = useQueryClient();
  const channel = useWebChannel(slug);
  const chatroomId = channel.data?.chatroomId;
  const channelId = channel.data?.channelId;

  const buffer = useMemo(() => (chatroomId === undefined || !enabled ? null : new ChatBuffer()), [chatroomId, enabled]);

  // Muted accounts stay out of the chat. Unmuting one fetches the history again to bring back what they said.
  const mutedUsers = useMutedUsers((s) => s.users);
  const mutedKey = mutedIdsKey(mutedUsers);
  const mutedBefore = useRef(new Set<number>());
  useEffect(() => {
    if (!buffer) return;
    const ids = new Set(mutedUsers.map((u) => u.id));
    const unmuted = [...mutedBefore.current].some((id) => !ids.has(id));
    mutedBefore.current = ids;
    buffer.setMuted(ids);
    if (unmuted && channelId !== undefined) {
      void getChatHistory(channelId).then(
        (history) => buffer.addHistory(history.messages),
        () => undefined,
      );
    }
    // The ids are what matters, not the list's identity.
  }, [buffer, mutedKey, channelId]);

  useEffect(() => {
    if (chatroomId === undefined || channelId === undefined || !buffer) return;
    let disposed = false;
    let subsRefresh: ReturnType<typeof setTimeout> | undefined;
    let historyRetry: ReturnType<typeof setTimeout> | undefined;
    let extrasTimer: ReturnType<typeof setTimeout> | undefined;
    let connected = false;
    /** The newest message time the socket or a history fetch has brought. */
    let newestSeen = 0;
    let liveSinceCheck = false;
    /** Set while the history waits out a 429: the rate-limit toast stays up until it comes. */
    let endWait: ((loaded: boolean) => void) | undefined;
    const historyStarted = Date.now();
    // Kick refuses bursts (429) now and then; without a retry the chat sat empty until new messages came.
    const loadHistory = (attempt: number, shareMs = 0): void => {
      getChatHistory(channelId, shareMs).then(
        (history) => {
          if (disposed) return;
          endWait?.(true);
          buffer.addHistory(history.messages);
          newestSeen = Math.max(newestSeen, newestAt(history.messages));
          if (history.pinned !== undefined) buffer.setPinned(history.pinned);
        },
        (error: unknown) => {
          // A 429 is waited out (the backend's cooldown refuses at once, so tries would run out in seconds while Kick limits for longer);
          // other failures get a few tries. History is a nicety: live chat works without it, so a lasting failure is let go.
          const limited =
            error instanceof KickError && error.kind === "rate_limited" && Date.now() - historyStarted < HISTORY_LIMIT_WAIT_MS;
          if (disposed || (!limited && (attempt >= HISTORY_ATTEMPTS || !(error instanceof KickError) || !error.isTransient))) {
            endWait?.(false);
            return;
          }
          if (limited) endWait ??= waitOutRateLimit();
          const retryDelay =
            error.retryAfterSecs !== undefined
              ? error.retryAfterSecs * 1000 + Math.random() * 2_000
              : HISTORY_RETRY_MS * 2 ** (attempt - 1);
          const cap = limited ? HISTORY_LIMIT_RETRY_MAX_MS : HISTORY_RETRY_MAX_MS;
          historyRetry = setTimeout(
            () => loadHistory(limited ? attempt : attempt + 1, shareMs),
            Math.min(Math.max(retryDelay, HISTORY_RETRY_MS), cap),
          );
        },
      );
    };
    // The history doesn't wait for the socket (lookup, token, handshake, subscribe take a second or more): chat shows at once.
    // A moment's wait first, so channels flicked past on the way somewhere else ask Kick for nothing.
    historyRetry = setTimeout(() => loadHistory(1, HISTORY_RETURN_MS), HISTORY_SETTLE_MS);
    let firstConnect = true;
    const source = connectKickChat(chatroomId, channelId, {
      onEvent: (event) => {
        buffer.push(event);
        if (event.type === "message") {
          newestSeen = Math.max(newestSeen, event.message.createdAt);
          liveSinceCheck = true;
        }
        if (event.type === "message" && event.message.sub) {
          clearTimeout(subsRefresh);
          subsRefresh = setTimeout(() => void queryClient.invalidateQueries({ queryKey: ["channel", slug] }), SUBS_REFRESH_DELAY_MS);
        }
      },
      // The stream began or ended: the channel is asked again now, not at the next poll (the player starts or stops with it).
      onLiveChange: () => {
        void queryClient.invalidateQueries({ queryKey: ["web-channel", slug] });
        void queryClient.invalidateQueries({ queryKey: ["channel", slug] });
      },
      // A moderator switched slow, emotes, followers or subscribers only: the rules strip and the composer follow at once.
      onRulesChange: () => void queryClient.invalidateQueries({ queryKey: ["chat-rules", slug] }),
      onRaid: (target) => offerRaid(slug, target),
      onGoal: (goal) => queryClient.setQueryData<ChannelGoal[]>(["channel-goals", slug], (goals) => applyGoalEvent(goals, goal)),
      onPing: (ms) => buffer.setPing(ms),
      onStatus: (status, retryAt) => {
        buffer.setStatus(status, retryAt);
        connected = status === "connected";
        // Fetched again once subscribed, so what was said before the subscription (or during a drop) is filled in. Only on opening may
        // the fetch made a moment ago stand in for it; after a reconnect it is always a new one.
        if (status === "connected") {
          clearTimeout(historyRetry);
          loadHistory(1, historyShareMs(firstConnect));
          firstConnect = false;
          // Wait briefly before asking for an existing poll/prediction so quick channel switches cost no kick.com requests.
          clearTimeout(extrasTimer);
          extrasTimer = setTimeout(() => {
            if (disposed) return;
            void getPoll(slug).then((poll) => !disposed && poll && buffer.setPoll(poll));
            void getPrediction(slug).then((prediction) => {
              if (!disposed && prediction && (prediction.state === "ACTIVE" || prediction.state === "LOCKED"))
                buffer.setPrediction(prediction);
            });
          }, 3_000);
        }
      },
    });
    // A quiet feed is asked against the history: a quiet chat agrees with it, a stuck socket doesn't. What it missed is filled in either way.
    const quietCheck = setInterval(() => {
      if (!connected || liveSinceCheck) {
        liveSinceCheck = false;
        return;
      }
      void getChatHistory(channelId).then(
        (history) => {
          if (disposed) return;
          buffer.addHistory(history.messages);
          const historyNewest = newestAt(history.messages);
          if (feedMissedChat(newestSeen, historyNewest)) {
            logToFile("warn", `chat feed went quiet, history is ${Math.round((historyNewest - newestSeen) / 1000)} s ahead: reconnecting`);
            source.reconnect?.();
          }
          newestSeen = Math.max(newestSeen, historyNewest);
        },
        () => undefined,
      );
    }, QUIET_CHECK_MS);
    // The biggest bets (the 1/2 next to names) come only from the API: read again while betting is open, and once more after it locks.
    let lockedRead: string | null = null;
    const predictionPoll = setInterval(() => {
      const current = buffer.getSnapshot().prediction;
      if (!current || !(current.state === "ACTIVE" || (current.state === "LOCKED" && lockedRead !== current.id))) return;
      if (current.state === "LOCKED") lockedRead = current.id;
      void getPrediction(slug).then((fresh) => {
        const now = buffer.getSnapshot().prediction;
        if (!disposed && fresh && now?.id === fresh.id) buffer.setPrediction(mergePrediction(now, fresh, false));
      });
    }, PREDICTION_POLL_MS);
    // Kick took our message but the socket never echoed it: read it from the history instead of losing it until a refresh.
    buffer.onEchoLost = () =>
      getChatHistory(channelId).then(
        (history) => !disposed && buffer.addHistory(history.messages),
        () => undefined,
      );
    return () => {
      disposed = true;
      endWait?.(false);
      clearTimeout(subsRefresh);
      clearTimeout(historyRetry);
      clearTimeout(extrasTimer);
      clearInterval(quietCheck);
      clearInterval(predictionPoll);
      source.dispose();
      buffer.dispose();
    };
  }, [chatroomId, channelId, buffer, slug, queryClient]);

  return { buffer, channelId, lookupError: chatroomId === undefined ? channel.error : null, retryLookup: channel.refetch };
}

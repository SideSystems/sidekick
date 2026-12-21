import { useQueryClient } from "@tanstack/react-query";
import { describeError, toKickError } from "@/kick/errors";
import { banUser, timeoutUser, unbanUser } from "@/kick/official/moderation";
import type { ChatMessage } from "@/kick/types";
import { getChannelUser } from "@/kick/unofficial/channelUser";
import {
  banByName,
  cancelPrediction,
  clearChat,
  editBannedWords,
  raidChannel,
  setMinimumAccountAge,
  setShowViewCount,
  createPoll,
  createPrediction,
  deleteMessage,
  endPoll,
  lockPrediction,
  pinMessage,
  resolvePrediction,
  setChatMode,
  setStreamCategory,
  setStreamTitle,
  unbanByName,
  unpinMessage,
  type PollDraft,
  type PredictionDraft,
} from "@/kick/unofficial/modTools";
import { useSession } from "@/features/auth/session";
import { useChannel } from "@/features/channel/useChannel";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import { logInfo } from "@/lib/logger";
import { useQuickTimeoutMinutes } from "./modPrefs";
import { useLiveChat } from "./liveChat";
import { findCategory } from "./categoryCommand";
import { clipLastMoments } from "@/features/clips/clipCommand";
import { DEFAULT_CLIP_SECONDS, parseModCommand, type ModCommand } from "./modCommands";
import { requestUserCard } from "./userCardBus";
import { recordPunishment } from "./punishmentLog";
import { openModPanel, openPredictionTools } from "./modPanel";
import { showModFeedback } from "./modFeedback";
import { t } from "@/i18n";

export interface ModTarget {
  id: number;
  username: string;
}

/** Why a moderation call failed; the official ones also fail like this when the token predates the moderation permission. */
export function moderationError(error: unknown, official: boolean): string {
  const e = toKickError(error);
  const base = describeError(e);
  if (official && e.kind === "http" && (e.status === 401 || e.status === 403)) {
    return t(
      "{base} If you can moderate this person, sign out and back in (Settings → Account) so SideKick gets the moderation permission.",
      { base: base },
    );
  }
  return base;
}

/** The one length Kick accepts for a pinned message (kick.com sends it too; others are refused as "invalid data"). */
const KICK_PIN_MINUTES = 20;

export function formatMinutes(minutes: number): string {
  if (minutes % 10_080 === 0) return `${minutes / 10_080} ${minutes === 10_080 ? "week" : "weeks"}`;
  if (minutes % 1_440 === 0) return `${minutes / 1_440} ${minutes === 1_440 ? "day" : "days"}`;
  if (minutes % 60 === 0) return `${minutes / 60} h`;
  return t("{minutes} min", { minutes: minutes });
}

/**
 * What a moderator can do in a channel. `can` needs a moderator or broadcaster role there
 * (from Kick's `me`, so the kick.com sign-in) and the app sign-in the official API wants.
 * Every action reports its result in the chat's feedback strip.
 */
export function useModeration(slug: string) {
  const phase = useSession((s) => s.phase);
  const myId = useSession((s) => s.user?.id ?? null);
  const myName = useSession((s) => s.user?.name ?? null);
  const moderator = useChannelMe(slug).data?.moderator ?? false;
  const broadcasterUserId = useChannel(slug).identity?.userId ?? null;
  const webChannel = useWebChannel(slug).data;
  const chatroomId = webChannel?.chatroomId ?? null;
  const quickMinutes = useQuickTimeoutMinutes();
  const queryClient = useQueryClient();

  const can = phase === "signed_in" && moderator && broadcasterUserId !== null;
  const iAmBroadcaster = myId !== null && myId === broadcasterUserId;

  /** Not yourself, not the broadcaster, and other moderators only for the broadcaster. */
  const canModerate = (sender: ModTarget, roles: ReadonlyArray<{ type: string }> = []): boolean => {
    if (!can) return false;
    if (sender.id === myId || sender.id === broadcasterUserId) return false;
    const privileged = roles.some((r) => r.type === "broadcaster" || r.type === "staff" || (r.type === "moderator" && !iAmBroadcaster));
    return !privileged;
  };

  const refreshCard = (username: string) => {
    void queryClient.invalidateQueries({ queryKey: ["channel-user", slug, username.toLowerCase()] });
    void queryClient.invalidateQueries({ queryKey: ["channel-bans", slug] });
  };

  /** Keeps what was done to a chatter, for the history on their card. */
  const note = (target: ModTarget, kind: "timeout" | "ban" | "unban", extra: { minutes?: number; reason?: string }) =>
    recordPunishment({
      slug,
      userId: target.id,
      kind,
      by: myName ?? undefined,
      ...(extra.minutes ? { minutes: extra.minutes } : {}),
      ...(extra.reason ? { reason: extra.reason } : {}),
    });

  const act = async (done: string, official: boolean, task: () => Promise<void>, undo?: () => void): Promise<boolean> => {
    // The state the app judged this by, so a report shows why a control was (or wasn't) there.
    logInfo(
      `mod: ${done} (channel=${slug} phase=${phase} moderator=${moderator} myId=${myId ?? "none"} broadcasterId=${broadcasterUserId ?? "none"} chatroomId=${chatroomId ?? "none"})`,
    );
    try {
      await task();
      logInfo(`mod: done: ${done}`);
      showModFeedback("ok", done, undo ? { label: "Undo", run: undo } : undefined);
      return true;
    } catch (e) {
      const kick = toKickError(e);
      logInfo(`mod: FAILED: ${done} -> ${kick.kind}${kick.status ? ` ${kick.status}` : ""}${kick.detail ? ` "${kick.detail}"` : ""}`);
      showModFeedback("error", moderationError(e, official));
      return false;
    }
  };

  /**
   * Bans, timeouts and unbans go the way kick.com's own moderators do (by name, with the website session) and
   * fall back to the public API. In a moderator's log the public API's timeout worked while her chat messages
   * and unbans were refused (403) until it was lifted, and kick.com's call let all of it through.
   */
  const viaWebThenOfficial = async (name: string, viaWeb: () => Promise<void>, viaOfficial: () => Promise<void>) => {
    try {
      await viaWeb();
    } catch (e) {
      const refused = toKickError(e);
      logInfo(`mod: ${name} via kick.com failed (${refused.kind}${refused.status ? ` ${refused.status}` : ""}), trying the public API`);
      // A bad request or a rate limit would fail the same way there.
      if (refused.kind === "rate_limited" || (refused.kind === "http" && (refused.status === 400 || refused.status === 422))) throw e;
      try {
        await viaOfficial();
      } catch (officialError) {
        // The site's answer says more than the public API's bare "Forbidden", unless the site wasn't reachable at all.
        throw refused.kind === "http" ? e : officialError;
      }
    }
  };

  const timeout = (target: ModTarget, minutes: number = quickMinutes, reason?: string) =>
    broadcasterUserId === null
      ? Promise.resolve(false)
      : target.id === myId
        ? // Never a timeout for yourself, whatever asked for it.
          (showModFeedback("error", t("You can't moderate yourself.")), Promise.resolve(false))
        : act(
            t("Timed out {username} for {v2}", { username: target.username, v2: formatMinutes(minutes) }),
            false,
            async () => {
              await viaWebThenOfficial(
                "timeout",
                () => banByName(slug, target.username, { minutes, reason }),
                () => timeoutUser(broadcasterUserId, target.id, minutes, reason),
              );
              note(target, "timeout", { minutes, reason });
              refreshCard(target.username);
            },
            () => void unban(target, "timeout"),
          );

  const ban = (target: ModTarget, reason?: string) =>
    broadcasterUserId === null
      ? Promise.resolve(false)
      : act(
          t("Banned {username}", { username: target.username }),
          false,
          async () => {
            await viaWebThenOfficial(
              "ban",
              () => banByName(slug, target.username, { reason }),
              () => banUser(broadcasterUserId, target.id, reason),
            );
            note(target, "ban", { reason });
            refreshCard(target.username);
          },
          () => void unban(target),
        );

  /** Lifts a ban or ends a timeout early; `kind` only words the confirmation (Kick's call is the same). */
  const unban = (target: ModTarget, kind: "ban" | "timeout" = "ban"): Promise<boolean> =>
    broadcasterUserId === null
      ? Promise.resolve(false)
      : act(
          kind === "timeout"
            ? t("Removed the timeout from {username}", { username: target.username })
            : t("Lifted the ban on {username}", { username: target.username }),
          false,
          async () => {
            await viaWebThenOfficial(
              "unban",
              () => unbanByName(slug, target.username),
              () => unbanUser(broadcasterUserId, target.id),
            );
            note(target, "unban", {});
            refreshCard(target.username);
          },
        );

  const remove = (messageId: string) =>
    chatroomId === null ? Promise.resolve(false) : act(t("Message deleted"), false, () => deleteMessage(chatroomId, messageId));

  const clear = () => act(t("Chat cleared"), false, () => clearChat(slug));

  /** These dashboard settings are keyed by channel id, which the channel lookup gives. */
  const channelId = webChannel?.channelId ?? null;

  const setAccountAge = (enabled: boolean, seconds: number) =>
    channelId === null || !can
      ? Promise.resolve(false)
      : act(enabled ? t("Account age on: {v1}", { v1: formatMinutes(seconds / 60) }) : t("Account age off"), false, () =>
          setMinimumAccountAge(channelId, enabled, seconds),
        );

  const addBannedWord = (word: string) =>
    channelId === null || !can
      ? Promise.resolve(false)
      : act(t("Banned word added: {word}", { word: word }), false, () => editBannedWords(channelId, { add: [word] }));
  const removeBannedWord = (word: string) =>
    channelId === null || !can
      ? Promise.resolve(false)
      : act(t("Banned word removed: {word}", { word: word }), false, () => editBannedWords(channelId, { remove: [word] }));

  /** Shows or hides the live viewer count. Only the broadcaster may. */
  const setViewCount = (show: boolean) => {
    if (channelId === null || !iAmBroadcaster) return Promise.resolve(false);
    return act(show ? t("Viewer count shown") : t("Viewer count hidden"), false, () => setShowViewCount(channelId, show));
  };

  /** Sends the viewers to another channel. Only the broadcaster may; Kick refuses it below its minimum of viewers. */
  const raid = (username: string) => {
    if (!iAmBroadcaster) return Promise.resolve(false);
    return act(t("Raid started: {username}", { username: username }), false, () => raidChannel(slug, username));
  };

  /** Pins a message (for the 20 minutes Kick allows); needs the message as Kick sent it (`source`). */
  const pin = (message: ChatMessage) => {
    const source = message.source;
    if (!source) {
      showModFeedback("error", t("This message can't be pinned."));
      return Promise.resolve(false);
    }
    return act(t("Message pinned for {v1}", { v1: formatMinutes(KICK_PIN_MINUTES) }), false, () =>
      pinMessage(slug, source, KICK_PIN_MINUTES * 60),
    );
  };
  const unpin = () => act(t("Message unpinned"), false, () => unpinMessage(slug));

  const startPoll = (draft: PollDraft) => act(t("Poll started"), false, () => createPoll(slug, draft));
  const stopPoll = () => act(t("Poll ended"), false, () => endPoll(slug));
  const startPrediction = (draft: PredictionDraft) => act(t("Prediction started"), false, () => createPrediction(slug, draft));
  const lockBets = (id: string) => act(t("Betting closed"), false, () => lockPrediction(slug, id));
  const settlePrediction = (id: string, winningOutcomeId: string) =>
    act(t("Prediction resolved"), false, () => resolvePrediction(slug, id, winningOutcomeId));
  const refundPrediction = (id: string) => act(t("Prediction cancelled, points refunded"), false, () => cancelPrediction(slug, id));

  /** Resolves a typed name to Kick's user id (the card lookup); a name Kick doesn't know is an error line. */
  const lookup = async (username: string): Promise<(ModTarget & { timedOut: boolean }) | null> => {
    try {
      const user = await queryClient.fetchQuery({
        queryKey: ["channel-user", slug, username.toLowerCase()],
        queryFn: () => getChannelUser(slug, username),
        staleTime: 60_000,
      });
      return { id: user.id, username: user.username, timedOut: user.ban !== null && !user.ban.permanent };
    } catch (e) {
      showModFeedback("error", t("Couldn't find {username}. {v2}", { username: username, v2: describeError(e) }));
      return null;
    }
  };

  /**
   * Runs a typed command. Returns false when `text` isn't a moderator command (send it as a message),
   * true when it was handled here (done, failed or explained).
   */
  /** `/category name`: Kick only lets a live stream change its category. */
  const changeCategory = async (name: string): Promise<void> => {
    if (webChannel && !webChannel.live) {
      showModFeedback("error", t("The channel has to be live to change its category."));
      return;
    }
    let match;
    try {
      match = await findCategory(name);
    } catch (e) {
      showModFeedback("error", moderationError(e, false));
      return;
    }
    if ("candidates" in match) {
      showModFeedback(
        "error",
        match.candidates.length > 0
          ? t('No category called "{name}". Did you mean: {v2}?', { name: name, v2: match.candidates.join(", ") })
          : t('No category called "{name}".', { name: name }),
      );
      return;
    }
    const changed = await act(t("Category set to {name}", { name: match.name }), false, () => setStreamCategory(slug, match.id));
    if (changed) {
      void queryClient.invalidateQueries({ queryKey: ["web-channel", slug] });
      void queryClient.invalidateQueries({ queryKey: ["channel", slug] });
    }
  };

  /** `/slow`, `/followonly`, `/subonly` and `/emoteonly`: Kick takes one chat mode at a time. */
  const changeMode = async (command: Extract<ModCommand, { kind: "mode" }>): Promise<boolean> => {
    if (channelId === null) return false;
    const id = channelId;
    const changed = await setModeFor(id, command);
    // The chat box and the dashboard read the rules from these; without it they show the old mode for a minute.
    if (changed) {
      void queryClient.invalidateQueries({ queryKey: ["web-channel", slug] });
      void queryClient.invalidateQueries({ queryKey: ["chat-settings", id] });
    }
    return changed;
  };

  const setModeFor = (id: number, { mode, on, value }: Extract<ModCommand, { kind: "mode" }>): Promise<boolean> => {
    const state = on ? t("on") : t("off");
    if (mode === "emoteonly") {
      return act(t("Emote-only mode {state}", { state: state }), false, () => setChatMode(id, { emotes_only_mode: { enabled: on } }));
    }
    if (mode === "subonly") {
      return act(t("Subscribers-only mode {state}", { state: state }), false, () =>
        setChatMode(id, { subscribers_only_mode: { enabled: on } }),
      );
    }
    if (mode === "slow") {
      // Like kick.com: a second apart when no time is given.
      const seconds = value ?? 1;
      return act(on ? t("Slow mode on: {seconds} s between messages", { seconds: seconds }) : t("Slow mode off"), false, () =>
        setChatMode(id, { slow_mode: { enabled: on, duration_seconds: seconds } }),
      );
    }
    const minutes = value ?? 0;
    return act(
      on ? `Followers-only mode on${minutes ? t(": following for {v1}", { v1: formatMinutes(minutes) }) : ""}` : "Followers-only mode off",
      false,
      () => setChatMode(id, { followers_only_mode: { enabled: on, duration_seconds: minutes ? minutes * 60 : 1 } }),
    );
  };

  /** Sets one chat mode; true when Kick took it. The dashboard's switches use this, so they can follow what Kick accepted. */
  const setMode = (mode: Extract<ModCommand, { kind: "mode" }>["mode"], on: boolean, value: number | null = null) =>
    can ? changeMode({ kind: "mode", mode, on, value }) : Promise.resolve(false);

  /** `/title text`: Kick only lets a live stream change its title. */
  const changeTitle = async (title: string): Promise<void> => {
    if (webChannel && !webChannel.live) {
      showModFeedback("error", t("The channel has to be live to change its title."));
      return;
    }
    const changed = await act(t("Title changed"), false, () => setStreamTitle(slug, title));
    if (changed) {
      void queryClient.invalidateQueries({ queryKey: ["web-channel", slug] });
      void queryClient.invalidateQueries({ queryKey: ["channel", slug] });
    }
  };

  /** `/clip [seconds] [title]`: anyone signed in may. Needs the stream to be live. */
  const makeClip = async (seconds: number | null, title: string | null): Promise<void> => {
    if (webChannel && !webChannel.live) {
      showModFeedback("error", t("The channel has to be live to make a clip."));
      return;
    }
    showModFeedback("ok", "Making the clip…");
    await act(t("Clip made"), false, async () => {
      const clip = await clipLastMoments(slug, seconds ?? DEFAULT_CLIP_SECONDS, title);
      logInfo(`clip command: made ${clip.id} (${clip.durationSeconds} s) in ${slug}`);
    });
  };

  const runCommand = async (text: string): Promise<boolean> => {
    const command = parseModCommand(text, { moderator: can });
    if (!command) return false;
    // Anyone signed in may clip; a viewer's other commands are plain text and never get here (see `parseModCommand`).
    if (command.kind === "clip") {
      await makeClip(command.duration, command.title);
      return true;
    }
    if (command.kind === "usage") {
      showModFeedback("error", command.message);
      return true;
    }
    if (!can) return false;
    // The command and who it is for; the reason's text stays out of the log.
    logInfo(
      `mod command: ${command.kind}${"username" in command ? ` target=${command.username}` : ""}${"minutes" in command && command.minutes ? ` minutes=${command.minutes}` : ""}`,
    );
    if (command.kind === "clear") {
      await clear();
      return true;
    }
    if (command.kind === "poll") {
      openModPanel("poll");
      return true;
    }
    if (command.kind === "prediction") {
      openPredictionTools(slug);
      return true;
    }
    if (command.kind === "polldelete") {
      await stopPoll();
      return true;
    }
    if (command.kind === "category") {
      await changeCategory(command.name);
      return true;
    }
    if (command.kind === "mode") {
      await changeMode(command);
      return true;
    }
    if (command.kind === "title") {
      await changeTitle(command.title);
      return true;
    }
    if (command.kind === "user") {
      requestUserCard(command.username);
      return true;
    }
    const target = await lookup(command.username);
    if (!target) return true;
    if (command.kind !== "unban" && !canModerate(target)) {
      showModFeedback("error", t("You can't moderate {username}.", { username: target.username }));
      return true;
    }
    switch (command.kind) {
      case "timeout":
        await timeout(target, command.minutes ?? quickMinutes, command.reason ?? undefined);
        break;
      case "ban":
        await ban(target, command.reason ?? undefined);
        break;
      case "unban":
        await unban(target, target.timedOut ? "timeout" : "ban");
        break;
      case "delete": {
        const messages = useLiveChat.getState().buffer?.getSnapshot().messages ?? [];
        const latest = [...messages].reverse().find((m) => m.sender.id === target.id && !m.deleted && !m.pending);
        if (latest) await remove(latest.id);
        else showModFeedback("error", t("No recent message from {username} to delete.", { username: target.username }));
        break;
      }
    }
    return true;
  };

  return {
    can,
    iAmBroadcaster,
    canModerate,
    quickMinutes,
    timeout,
    ban,
    unban,
    remove,
    clear,
    raid,
    channelId,
    setAccountAge,
    addBannedWord,
    removeBannedWord,
    setViewCount,
    pin,
    unpin,
    runCommand,
    setMode,
    startPoll,
    stopPoll,
    startPrediction,
    lockBets,
    settlePrediction,
    refundPrediction,
  };
}

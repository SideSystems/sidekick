import { KEY_BASE, KEY_NEUTRAL, KEY_PRIMARY } from "@/components/buttonStyles";
import { sendTwitchMessage } from "./twitchChatBuffer";
import { startTwitchSignIn, useTwitchScope, useTwitchSession } from "@/platforms/twitch/session";
import { parseChannelKey } from "@/lib/channelKey";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { CircleAlert, CornerUpLeft, Images, Smile } from "lucide-react";
import { ArrowUp } from "@/components/animate-ui/icons/arrow-up";
import { CelebrationCard } from "./CelebrationCard";
import { X } from "@/components/animate-ui/icons/x";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { logInfo } from "@/lib/logger";
import { UnbanAppeal } from "./UnbanAppeal";
import { explainRefusal, hasRestrictions, OPEN_CHAT, type ChatRules } from "@/kick/chatRules";
import { encodeKickEmotes, searchEmotes, type Emote } from "@/kick/emotes";
import { describeError, toKickError } from "@/kick/errors";
import { chatMessageFits, sendChatMessage } from "@/kick/official/chat";
import type { ChatBan } from "@/kick/unofficial/kickEmotes";
import { sendChatViaWebsite, type WebReply } from "@/kick/unofficial/chatSend";
import { useFinishSigningInHint, useKickSession } from "@/features/auth/kickSession";
import { signIn, useSession } from "@/features/auth/session";
import { useLiveChatRules, useWebChannel } from "@/features/channel/useWebChannel";
import { useSettled } from "@/hooks/useSettled";
import { EmotePicker } from "@/features/emotes/EmotePicker";
import { reuploadDiscordImage, uploadMediaFile } from "@/features/sidepicker/upload";
import { addPicture } from "@/features/sidepicker/store";
import { SidePicker } from "@/features/sidepicker/SidePicker";
import { savableKind } from "@/features/sidepicker/savable";
import { shortenLinks, stillInMessage, swapLink, type PendingSave } from "@/features/sidepicker/pendingSave";
import { ComposerImagePreview } from "./ChatLinks";
import { recordUse } from "@/features/emotes/emoteUsage";
import { countMessage } from "@/features/wrapped/activity";
import { useCatalog } from "@/features/emotes/useEmoteCatalog";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { useLibrary, type ChannelIdentity } from "@/features/library/library";
import { CHAT_INPUT_ID } from "./chatInputId";
import { cancelReply, clearComposerRequest, startReply, useComposerBus, useReplyTarget } from "./composerBus";
import { EmoteEditor, type EmoteEditorHandle } from "./EmoteEditor";
import { messageHistory } from "./messageHistory";
import { rateLimitFor, type RateLimit } from "./rateLimit";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import { CommandsButton } from "@/features/integrations/CommandsButton";
import { useBotCommands } from "@/features/integrations/useBotCommands";
import { botCompletionFor } from "./botCompletion";
import { completionAt, matchChatters, replaceRange, tabCompletionAt, type CompletionTarget } from "./composerText";
import { EMOTES_SCOPE } from "@/platforms/twitch/userEmotes";
import { IdentityButton } from "./IdentitySettings";
import { TwitchReconnect } from "./TwitchIdentityPanel";
import { QuickBar } from "./QuickBar";
import { useLiveChat } from "./liveChat";
import { optimisticMessage } from "./optimisticMessage";
import { isCollectibleRefusal, playNotOwnedMeme } from "./notOwnedMeme";
import {
  argumentPresets,
  categoryQuery,
  commandArgumentAt,
  commandCompletionFor,
  commandGhosts,
  commandMarks,
  commandUsageAt,
  parseModCommand,
  tabStep,
} from "./modCommands";
import { CategorySuggestions, useCategorySuggestions } from "./CategorySuggestions";
import { useModeration } from "./useModeration";
import { t } from "@/i18n";
import { useChatLock, LockPlaceholder } from "./composer/chatLock";
import { type Gate, useFollowGate, RulesStrip } from "./composer/chatGate";
import type { Completion } from "./composer/completion";
import { Suggestions, CommandUsage, CommandHelp, BotSuggestions } from "./composer/suggestionLists";
import { RateIndicator, Cooldown } from "./composer/sendState";

/**
 * Sending uses the official API (`chat:write`); the message then arrives via
 * the socket. Chat rules (followers/subscribers/emotes-only, slow mode) come
 * from the channel data and explain refusals before and after they happen.
 */
export function ChatInput({
  slug,
  identity,
  chatters,
  quickBar = true,
}: {
  slug: string;
  identity: ChannelIdentity | null;
  /** Usernames of recent messages, oldest first (for @ completion). */
  chatters: () => string[];
  /** The quick emotes and pinned copypastas above the box; SideChat can leave them out. */
  quickBar?: boolean;
}) {
  const phase = useSession((s) => s.phase);
  const finishHint = useFinishSigningInHint("…");
  const channel = useWebChannel(slug);
  const liveRules = useLiveChatRules(slug, useSettled(slug, 2_000));
  const rules = liveRules.data ?? channel.data?.chatRules ?? OPEN_CHAT;
  const followGate = useFollowGate(slug, rules);
  const me = useChannelMe(slug);
  const moderator = me.data?.moderator ?? false;
  // Moderators and the broadcaster chat whatever the followers-only rule says. Until Kick has told us
  // the role, nothing is blocked either (a moderator would see "follow to chat" for a moment otherwise).
  const gate: Gate = moderator || me.isLoading ? { kind: "open" } : followGate;
  // A blocked composer is the thing users report; the state it was decided on explains it.
  useEffect(() => {
    if (followGate.kind === "open" && gate.kind === "open") return;
    logInfo(
      `chat gate: ${slug} gate=${gate.kind} follow=${followGate.kind} followersOnly=${rules.followersOnly ? `${rules.followersOnly.minFollowMinutes}min` : "no"} moderator=${moderator} roleLoading=${me.isLoading} followsFromKick=${useLibrary.getState().source === "kick"}`,
    );
  }, [slug, gate.kind, followGate.kind, moderator, me.isLoading, rules.followersOnly?.minFollowMinutes]);
  const { lock, checkBan } = useChatLock(slug, me.data?.ban ?? null);
  // A Twitch channel: the composer needs the Twitch sign-in, not Kick's.
  const twitch = parseChannelKey(slug).platform === "twitch";
  const twitchPhase = useTwitchSession((s) => s.phase);
  // Kept here: signing in again takes the composer away for a while, and what was typed must still be there after.
  const savedDraft = useRef("");
  const canWrite = twitch ? twitchPhase === "signed-in" : phase === "signed_in";

  return (
    <div className="p-3 pt-2">
      {hasRestrictions(rules) && <RulesStrip slug={slug} rules={rules} gate={gate} identity={identity} />}
      {phase === "signed_in" && lock === null && me.data?.celebration && channel.data?.chatroomId !== undefined && (
        // Keyed by the celebration: a new one starts open, whatever happened to the last.
        <CelebrationCard key={me.data.celebration.id} slug={slug} chatroomId={channel.data.chatroomId} celebration={me.data.celebration} />
      )}
      {canWrite && !twitch && lock?.permanent && <UnbanAppeal slug={slug} />}
      {canWrite ? (
        <Composer
          savedDraft={savedDraft}
          slug={slug}
          broadcasterUserId={identity?.userId ?? null}
          rules={rules}
          refreshRules={liveRules.refetch}
          blocked={gate.kind === "must_follow" || gate.kind === "wait" || lock !== null}
          lock={lock}
          checkBan={checkBan}
          chatters={chatters}
          quickBar={quickBar}
          rateLimit={rateLimitFor(moderator, rules.slowModeSeconds)}
        />
      ) : twitch ? (
        <Button variant="primary" className="w-full" onClick={() => void startTwitchSignIn()} disabled={twitchPhase === "pending"}>
          {twitchPhase === "pending" ? t("Confirm the code on Twitch…") : t("Sign in to Twitch to chat")}
        </Button>
      ) : (
        <Button variant="primary" className="w-full" onClick={() => void signIn()} disabled={phase === "signing_in" || phase === "setup"}>
          {phase === "signing_in" ? finishHint : t("Sign in to chat")}
        </Button>
      )}
    </div>
  );
}

/** How long the message box knocks when Tab has no further argument to go to. */
const KNOCK_MS = 260;

/** Suggestions shown at once while completing; arrows move, Tab/Enter accept. */
const SUGGESTION_LIMIT = 8;
/** Emotes and chatters scroll in the list, so many more are offered. */
const SCROLL_SUGGESTION_LIMIT = 100;

function Composer({
  savedDraft,
  broadcasterUserId,
  rules,
  refreshRules,
  blocked,
  lock,
  checkBan,
  chatters,
  quickBar,
  rateLimit,
  slug,
}: {
  slug: string;
  /** The text to start with, kept up to date with what is typed. */
  savedDraft: RefObject<string>;
  quickBar: boolean;
  /** Timed out or banned in this chat. */
  lock: ChatBan | null;
  /** Re-reads the ban state; a refused send may mean we were just timed out. */
  checkBan(): void;
  rateLimit: RateLimit;
  broadcasterUserId: number | null;
  rules: ChatRules;
  refreshRules: () => Promise<{ data?: ChatRules | null }>;
  /** The followers-only rule doesn't allow this user yet (see the rules strip). */
  blocked: boolean;
  /** Usernames of recent messages, oldest first (for @ completion). */
  chatters: () => string[];
}) {
  const catalog = useCatalog();
  const editorRef = useRef<EmoteEditorHandle>(null);
  const [draft, setDraft] = useState(savedDraft.current);
  useEffect(() => {
    if (savedDraft.current) editorRef.current?.setValue(savedDraft.current, savedDraft.current.length);
  }, [savedDraft]);
  useEffect(() => {
    savedDraft.current = draft;
  }, [draft, savedDraft]);
  const [error, setError] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [sidePickerOpen, setSidePickerOpen] = useState(false);
  const sidePickerSeen = useSettings((s) => s.sidePickerSeen);
  const [completion, setCompletion] = useState<Completion | null>(null);
  const reply = useReplyTarget((s) => s.target);
  /** When recent messages were sent, for the rate indicator. */
  const [sentAt, setSentAt] = useState<number[]>([]);
  const moderation = useModeration(slug);
  const bots = useBotCommands(slug, broadcasterUserId, moderation.can);
  const webSessionConnected = useKickSession((s) => s.status === "connected");
  const webChannel = useWebChannel(slug).data;
  const chatroomId = webChannel?.chatroomId ?? null;
  // Once the name is typed and a space follows, the command's usage with the argument being typed marked.
  // How far Tab has moved on through a command's optional arguments after the last space; any typing resets it. A ref as well,
  // because the box draws its pills from a function that must see the latest value when it is rebuilt at once.
  const [tabbed, setTabbedState] = useState(0);
  const tabbedRef = useRef(0);
  const setTabbed = (value: number) => {
    tabbedRef.current = value;
    setTabbedState(value);
  };
  // The box knocks when Tab has nowhere to go.
  const [knocking, setKnocking] = useState(false);
  const knock = () => {
    setKnocking(true);
    setTimeout(() => setKnocking(false), KNOCK_MS);
  };
  const commandUsage = commandUsageAt(draft, moderation.can, tabbed);
  const commandArgument = commandUsage ? commandArgumentAt(draft, moderation.can, tabbed) : null;
  const presets = argumentPresets(commandArgument);
  /** Puts a usual value in place of the word being typed. */
  const pickPreset = (value: string) => {
    if (!commandArgument) return;
    const next = replaceRange(draft, commandArgument.word.start, commandArgument.word.end, value);
    applyText(next.text, next.caret);
  };
  // /category name: the categories that match what is typed so far.
  const typedCategory = moderation.can ? categoryQuery(draft) : null;
  const categories = useCategorySuggestions(typedCategory);
  const [categoryIndex, setCategoryIndex] = useState(0);
  // Start on the category that is typed out in full, if the list has it; the list's names, not its identity, decide when to reset.
  const categoryNames = categories.map((c) => c.name).join("|");
  useEffect(() => {
    const exact = categories.findIndex((c) => c.name.toLowerCase() === typedCategory?.toLowerCase());
    setCategoryIndex(Math.max(0, exact));
  }, [typedCategory, categoryNames]);
  const pickCategory = (index: number) => {
    const name = categories[index]?.name;
    if (name) applyText(`/category ${name}`, `/category ${name}`.length);
  };

  // Choosing "Reply" puts the caret here; leaving the channel drops the reply.
  useEffect(() => {
    if (reply) editorRef.current?.focus();
  }, [reply]);
  useEffect(() => cancelReply, []);

  // Alt+E opens the emote picker from anywhere.
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.repeat || event.code !== "KeyE") return;
      event.preventDefault();
      setPickerOpen((open) => !open);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Clears the cooldown without a ticking timer when nothing displays it.
  useEffect(() => {
    if (cooldownUntil === 0) return;
    const timer = setTimeout(() => setCooldownUntil(0), Math.max(0, cooldownUntil - Date.now()));
    return () => clearTimeout(timer);
  }, [cooldownUntil]);

  // Locked: the box shows only its placeholder; what was typed comes back when it opens.
  const stashed = useRef("");
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (lock) {
      if (draft !== "") {
        stashed.current = draft;
        setDraft("");
        editor.setValue("", 0);
      }
    } else if (stashed.current !== "" && editor.getText() === "") {
      const text = stashed.current;
      stashed.current = "";
      setDraft(text);
      editor.setValue(text, text.length);
    }
    // Only the lock changing matters.
  }, [lock !== null]);

  const content = encodeKickEmotes(draft.trim(), catalog.kick);
  const tooLong = !chatMessageFits(content);
  const coolingDown = cooldownUntil > 0;
  const [pendingSave, setPendingSave] = useState<PendingSave | null>(null);
  /** A Discord picture is being copied to ctrlv before its message goes out. */
  const [saving, setSaving] = useState(false);
  const canSend = content.length > 0 && !tooLong && !coolingDown && !blocked && broadcasterUserId !== null && !saving;

  const suggest = (target: CompletionTarget | null): Completion | null => {
    if (!target) return null;
    const emotes = target.kind === "emote" ? searchEmotes(catalog.usable, target.query, SCROLL_SUGGESTION_LIMIT, target.bare) : [];
    // A plain word that already is the only match needs no list.
    if (target.bare && emotes.length === 1 && emotes[0]?.name === target.query) return null;
    const users = target.kind === "user" ? matchChatters(chatters(), target.query, SCROLL_SUGGESTION_LIMIT) : [];
    // A name typed out in full in a command needs no list: Enter then sends the command.
    if (target.plain && users.length === 1 && users[0]?.toLowerCase() === target.query.toLowerCase()) return null;
    return emotes.length || users.length ? { target, emotes, users, commands: [], bots: [], values: [], index: 0 } : null;
  };

  /**
   * The list for a command being typed: the commands that fit its name, a chatter for its name argument, or the usual values
   * for another argument. Undefined when the text is no command (emotes then complete as usual); null when there is nothing to offer.
   */
  const commandCompletionAt = (text: string, caret: number): Completion | null | undefined => {
    const found = commandCompletionFor(text.slice(0, caret), moderation.can, tabbedRef.current);
    if (!found) return found;
    if (found.kind === "user") {
      return suggest({ kind: "user", query: found.query, start: found.start, end: caret, plain: true });
    }
    const target: CompletionTarget = { kind: found.kind, query: found.query, start: found.start, end: caret };
    return found.kind === "command"
      ? { target, emotes: [], users: [], commands: [...found.commands], bots: [], values: [], index: 0 }
      : { target, emotes: [], users: [], commands: [], bots: [], values: [...found.values], index: 0 };
  };

  /** The bots' commands that fit "!" and some letters at the start of the message. */
  const botCompletionAt = (text: string, caret: number): Completion | null => {
    const found = botCompletionFor(text.slice(0, caret), bots.commands, SUGGESTION_LIMIT);
    if (!found) return null;
    const target: CompletionTarget = { kind: "bot", query: found.query, start: found.start, end: caret };
    return { target, emotes: [], users: [], commands: [], bots: found.matches, values: [], index: 0 };
  };

  /** Writes text and caret, then re-evaluates completion for the new caret. */
  const applyText = (text: string, caret: number) => {
    setDraft(text);
    if (error) setError(null);
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    editor.setValue(text, caret);
  };

  const canReadEmotes = useTwitchScope(EMOTES_SCOPE);
  const needsEmoteScope = parseChannelKey(slug).platform === "twitch" && !canReadEmotes;
  const lookupEmote = (name: string) => catalog.kick.get(name) ?? catalog.words.get(name);
  /** Caret right after an emote converted while typing; the space typed next is already there. */
  const autoSpaceAt = useRef<number | null>(null);
  const onEditorChange = (text: string, caret: number) => {
    autoSpaceAt.current = null;
    if (tabbedRef.current !== 0) setTabbed(0);
    messageHistory.reset();
    // Deleting never converts: Backspace removing the space after an emote must not bring it back
    // (that made the emote impossible to delete).
    const deleting = text.length < draft.length;
    const inCommand = commandCompletionAt(text, caret);
    if (inCommand !== undefined) {
      setDraft(text);
      if (error) setError(null);
      setCompletion(inCommand);
      return;
    }
    const botList = botCompletionAt(text, caret);
    if (botList) {
      setDraft(text);
      if (error) setError(null);
      setCompletion(botList);
      return;
    }
    const target = completionAt(text, caret);
    // A name only one emote can be turns into it right away.
    if (target?.bare && !deleting && !useSettings.getState().emoteReplaceOnSpace) {
      const matches = searchEmotes(catalog.usable, target.query, 2, true);
      if (matches.length === 1 && matches[0]?.name === target.query) {
        const next = replaceRange(text, target.start, target.end, target.query);
        setCompletion(null);
        applyText(next.text, next.caret);
        autoSpaceAt.current = next.caret;
        return;
      }
    }
    setDraft(text);
    if (error) setError(null);
    // The list opens on its own per the setting; Tab always completes.
    const mode = useSettings.getState().emoteSuggestions;
    const allowed = target?.kind === "emote" && (mode === "off" || (target.bare && mode === "colon")) ? null : target;
    setCompletion(suggest(allowed));
  };

  const accept = (current: Completion, index = current.index) => {
    const { target } = current;
    const user = current.users[index];
    const command = current.commands[index];
    const bot = current.bots[index];
    const value =
      target.kind === "emote"
        ? current.emotes[index]?.name
        : target.kind === "command"
          ? command && `/${command.name}`
          : target.kind === "bot"
            ? bot && `!${bot.name}`
            : target.kind === "value"
              ? current.values[index]
              : user && (target.plain ? user : `@${user}`);
    if (!value) return;
    const next = replaceRange(draft, target.start, target.end, value);
    applyText(next.text, next.caret);
    // What was picked in a command opens the list for what comes next: a chatter after /timeout, its usual lengths after that.
    setCompletion(
      target.kind === "command" || target.kind === "value" || target.plain ? (commandCompletionAt(next.text, next.caret) ?? null) : null,
    );
  };

  const insertEmote = (emote: Emote) => {
    const caret = editorRef.current?.getCaret() ?? draft.length;
    const next = replaceRange(draft, caret, caret, emote.name);
    applyText(next.text, next.caret);
  };

  /** Twitch: the text goes as typed (emotes are words there) through the chat's own connection; a reply carries Twitch's reply tag. */
  const sendToTwitch = async (text: string, fromDraft: boolean) => {
    const body = text.trim();
    if (!body || coolingDown) return;
    const replyTarget = fromDraft ? reply : null;
    setError(null);
    setCompletion(null);
    if (fromDraft) {
      setDraft("");
      editorRef.current?.setValue("", 0);
      cancelReply();
      messageHistory.push(text);
    }
    const sent = await sendTwitchMessage(
      slug,
      body,
      replyTarget ? { id: replyTarget.messageId, username: replyTarget.username, text: replyTarget.text } : null,
    );
    if (sent) return countMessage(slug);
    // Not connected or not signed in: the text comes back.
    if (fromDraft) {
      setDraft(text);
      editorRef.current?.setValue(text, text.length);
    }
    setError(t("Not sent: the Twitch chat is not connected. Try again in a moment."));
  };

  /**
   * Sends `text` (the draft, or a copypasta) with Kick emote names encoded as
   * tokens. The box clears at once, like a messenger; if Kick refuses the
   * message, the text (and the reply) come back with the reason.
   */
  const send = async (text: string, fromDraft: boolean, save?: PendingSave) => {
    if (parseChannelKey(slug).platform === "twitch") return sendToTwitch(text, fromDraft);
    const encoded = encodeKickEmotes(text.trim(), catalog.kick);
    if (!encoded || !chatMessageFits(encoded) || coolingDown || blocked || broadcasterUserId === null) return;
    // A command (a moderator's /timeout, /ban…, anyone's /clip) never reaches chat. Misused, it keeps the text and says how to use it.
    if (fromDraft) {
      const command = parseModCommand(text, { moderator: moderation.can });
      if (command?.kind === "usage") {
        void moderation.runCommand(text);
        return;
      }
      if (command) {
        setError(null);
        setCompletion(null);
        setDraft("");
        editorRef.current?.setValue("", 0);
        messageHistory.push(text);
        void moderation.runCommand(text);
        return;
      }
    }
    // Only the typed message answers; a copypasta chip sends a normal message.
    const replyTarget = fromDraft ? reply : null;
    setError(null);
    setCompletion(null);
    if (fromDraft) {
      setDraft("");
      editorRef.current?.setValue("", 0);
      cancelReply();
    }
    // Moderators and the broadcaster are exempt from slow mode.
    if (rules.slowModeSeconds && !moderation.can) setCooldownUntil(Date.now() + rules.slowModeSeconds * 1000);
    if (fromDraft) messageHistory.push(text);
    const now = Date.now();
    setSentAt((list) => [...list.filter((t) => now - t < 60_000), now]);
    // Show it under the newest message at once, dimmed; it joins the chat in its real place when Kick echoes it, and a refusal takes it back out.
    const live = useLiveChat.getState();
    const user = useSession.getState().user;
    const shown = live.slug === slug && live.buffer && user ? live.buffer : null;
    const optimistic = shown && user ? optimisticMessage(encoded, user, shown.getSnapshot().messages, replyTarget) : null;
    if (shown && optimistic) shown.addOptimistic(optimistic);
    // The website's own route is what kick.com uses, and the quicker one (about 0.45 s against 0.5 to 1 s for the public API), and it
    // takes accounts the public API answers 403 to. A reply needs its original's sender for it; without that only the public API can send it.
    const original = replyTarget ? shown?.getSnapshot().messages.find((m) => m.id === replyTarget.messageId) : undefined;
    const webReply: WebReply | undefined =
      replyTarget && original
        ? { messageId: replyTarget.messageId, content: replyTarget.text, senderId: original.sender.id, username: replyTarget.username }
        : undefined;
    const websiteRoom = webSessionConnected && chatroomId !== null && (!replyTarget || webReply) ? chatroomId : null;
    try {
      if (websiteRoom !== null) {
        try {
          await sendChatViaWebsite(websiteRoom, encoded, webReply);
        } catch (refused) {
          // Only a session or route problem moves on to the public API; any other answer (slow mode, a ban) is the real one, and
          // sending again could post the message twice.
          const refusal = toKickError(refused);
          if (refusal.kind !== "http" || ![401, 403, 404, 419].includes(refusal.status ?? 0)) throw refused;
          logInfo(`chat send: kick.com refused (${refusal.status}), sent through the public API instead (${slug})`);
          await sendChatMessage(broadcasterUserId, encoded, replyTarget?.messageId);
        }
      } else {
        await sendChatMessage(broadcasterUserId, encoded, replyTarget?.messageId);
      }
      if (shown && optimistic) shown.confirmOptimistic(optimistic.id);
      if (save) addPicture(save.link, save.name);
      countMessage(slug);
      recordUse(
        text.split(/\s+/).flatMap((word) => {
          const emote = catalog.kick.get(word) ?? catalog.words.get(word);
          return emote ? [emote] : [];
        }),
      );
    } catch (e) {
      if (shown && optimistic) shown.discardOptimistic(optimistic.id);
      setCooldownUntil(0);
      // Give the text back unless something new was typed meanwhile.
      const editor = editorRef.current;
      if (fromDraft && editor && editor.getText() === "") {
        setDraft(text);
        editor.setValue(text, text.length);
        if (replyTarget) startReply(replyTarget);
      }
      const kickError = toKickError(e);
      logInfo(
        `chat send failed: ${slug} ${kickError.kind}${kickError.status ? ` ${kickError.status}` : ""}${kickError.detail ? ` "${kickError.detail}"` : ""} (length=${text.length} reply=${replyTarget ? "yes" : "no"} moderator=${moderation.can} subscribersOnly=${rules.subscribersOnly} followersOnly=${rules.followersOnly ? "yes" : "no"} emotesOnly=${rules.emotesOnly} slow=${rules.slowModeSeconds ?? "no"})`,
      );
      if (isCollectibleRefusal(kickError.detail)) playNotOwnedMeme();
      if (kickError.kind === "http" && kickError.status === 403) {
        checkBan();
        // Rules may have changed since we loaded them; explain with fresh ones.
        const fresh = await refreshRules().catch(() => null);
        setError(explainRefusal(fresh?.data ?? rules, moderation.can));
      } else if (kickError.kind === "rate_limited") {
        // Kick answers a message sent too soon after the last ones with the same 429 as an overloaded API; the general text would blame requests.
        setError(t("You are sending messages too fast. Wait a moment and try again."));
      } else {
        setError(describeError(kickError));
      }
    }
  };

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!canSend) return;
    let text = draft;
    let save = stillInMessage(pendingSave, draft) ? pendingSave : null;
    let saveFailed = false;
    // A Discord picture's own link expires: the message carries a copy on ctrlv. If the copy fails the message still goes out as typed.
    if (save?.kind === "discord-image") {
      setSaving(true);
      try {
        const link = await reuploadDiscordImage(save.link);
        text = swapLink(draft, save.link, link);
        save = { ...save, link };
      } catch {
        saveFailed = true;
        save = null;
      } finally {
        setSaving(false);
      }
    }
    setPendingSave(null);
    // Any other Discord picture in the message gets a ctrlv copy too (short, and it doesn't expire); a failed copy keeps the long link.
    const discord = saveFailed ? [] : [...new Set(text.split(/\s+/))].filter((word) => savableKind(word) === "discord-image");
    if (discord.length > 0) setSaving(true);
    for (const word of discord) {
      try {
        text = swapLink(text, word, await reuploadDiscordImage(word));
      } catch {
        // The long link still works for now.
      }
    }
    if (discord.length > 0) setSaving(false);
    text = shortenLinks(text);
    const sending = send(text, true, save ?? undefined);
    // send() clears the error line synchronously on its way in, so the notice goes up after that call; a refusal later replaces it.
    if (saveFailed) setError(t("Could not save to SidePicker."));
    await sending;
  };

  // A pasted image goes to Imgur and its link lands in the box, so nothing leaves for chat until the user presses Enter.
  const insertLink = (link: string) => {
    const editor = editorRef.current;
    const current = editor?.getText() ?? "";
    const caret = editor?.getCaret() ?? current.length;
    const before = current.slice(0, caret);
    const next = replaceRange(current, caret, caret, `${before === "" || /\s$/.test(before) ? "" : " "}${link} `);
    applyText(next.text, next.caret);
  };

  const pasteImage = async (file: File) => {
    setError(null);
    setSaving(true);
    try {
      insertLink(await uploadMediaFile(file));
    } catch (e) {
      setError(e instanceof Error && !("kind" in e) ? e.message : describeError(toKickError(e)));
    } finally {
      setSaving(false);
    }
  };

  // Text from outside the composer: "Mention" on a user card, copypasta chips.
  const busRequest = useComposerBus((s) => s.request);
  useEffect(() => {
    if (!busRequest) return;
    // Consume it: the bus outlives this composer, so a request left behind would replay in the next channel's.
    clearComposerRequest();
    if (busRequest.mode === "send") {
      void send(busRequest.text, false);
      return;
    }
    const caret = editorRef.current?.getCaret() ?? draft.length;
    const before = draft.slice(0, caret);
    const text = busRequest.spaced ? `${before === "" || /\s$/.test(before) ? "" : " "}${busRequest.text} ` : busRequest.text;
    const next = replaceRange(draft, caret, caret, text);
    applyText(next.text, next.caret);
    // Only a new request (seq) should act; the closures are this render's.
  }, [busRequest?.seq]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (categories.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setCategoryIndex((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + categories.length) % categories.length);
        return;
      }
      // Enter takes the highlighted category into the command; once the name is complete, it runs the command.
      const complete = categories[categoryIndex]?.name.toLowerCase() === typedCategory?.toLowerCase();
      if (event.key === "Tab" || (event.key === "Enter" && !event.shiftKey && !complete)) {
        event.preventDefault();
        pickCategory(categoryIndex);
        return;
      }
    }
    const count = completion
      ? Math.max(
          completion.emotes.length,
          completion.users.length,
          completion.commands.length,
          completion.bots.length,
          completion.values.length,
        )
      : 0;
    // Tab moves on through a command's arguments. A list of people or values that is open (and has been used or is being narrowed
    // by what is typed) owns Tab: it takes the highlighted one, which moves on as well.
    if (event.key === "Tab" && !event.shiftKey) {
      const editor = editorRef.current;
      const text = editor?.getText() ?? "";
      const argument = editor && editor.getCaret() === text.length ? commandArgumentAt(text, moderation.can, tabbedRef.current) : null;
      const listOwnsTab =
        completion !== null &&
        count > 0 &&
        (useSettings.getState().suggestionKeys === "tab" ||
          completion.target.kind === "user" ||
          completion.engaged === true ||
          (argument?.word.text ?? "") !== "");
      const step = argument && !listOwnsTab ? tabStep(text, moderation.can, tabbedRef.current) : null;
      if (step) {
        event.preventDefault();
        if (step.kind === "stop") return knock();
        const next = step.kind === "space" && !/\s$/.test(text) ? `${text} ` : text;
        setTabbed(step.tabbed);
        applyText(next, next.length);
        setCompletion(commandCompletionAt(next, next.length) ?? null);
        return;
      }
    }
    if (completion && count > 0) {
      const tabCycles = useSettings.getState().suggestionKeys === "tab";
      // Tab cycles and Enter picks (arrows left alone for the message history); otherwise arrows move and Tab picks.
      let step = 0;
      if (tabCycles) {
        if (event.key === "Tab") step = event.shiftKey ? -1 : 1;
      } else if (event.key === "ArrowDown") step = 1;
      else if (event.key === "ArrowUp") step = -1;
      if (step !== 0) {
        event.preventDefault();
        setCompletion({ ...completion, index: (completion.index + step + count) % count, engaged: true });
        return;
      }
      // The usual values are offered while a command is being typed: Enter sends it, unless one was chosen with Tab or the arrows.
      const enterPicks = completion.target.kind !== "value" || completion.engaged === true;
      const picks = tabCycles
        ? event.key === "Enter" && !event.shiftKey && enterPicks
        : event.key === "Tab" || (event.key === "Enter" && enterPicks && useSettings.getState().enterSelectsSuggestion);
      if (picks) {
        event.preventDefault();
        accept(completion);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        setCompletion(null);
        return;
      }
    }
    if (event.key === " " && autoSpaceAt.current !== null) {
      const at = autoSpaceAt.current;
      autoSpaceAt.current = null;
      if (editorRef.current?.getCaret() === at) {
        event.preventDefault();
        return;
      }
    }
    // ↑/↓ browse sent messages (with no suggestions open).
    if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.shiftKey && !event.altKey) {
      const editor = editorRef.current;
      const next = event.key === "ArrowUp" ? messageHistory.up(editor?.getText() ?? draft) : messageHistory.down();
      if (next !== null && editor) {
        event.preventDefault();
        setDraft(next);
        setCompletion(null);
        editor.setValue(next, next.length);
      }
      return;
    }
    if (event.key === "Escape" && reply) {
      event.preventDefault();
      cancelReply();
      return;
    }
    if (event.key === "Tab" && !event.shiftKey) {
      // 7TV-style: Tab completes the word at the caret.
      const editor = editorRef.current;
      const text = editor?.getText() ?? "";
      const caret = editor?.getCaret() ?? 0;
      const inCommand = editor ? commandCompletionAt(text, caret) : undefined;
      const found =
        inCommand !== undefined ? inCommand : editor ? (botCompletionAt(text, caret) ?? suggest(tabCompletionAt(text, caret))) : null;
      if (found) {
        event.preventDefault();
        const total = Math.max(found.emotes.length, found.users.length, found.commands.length, found.bots.length, found.values.length);
        if (total === 1) accept(found, 0);
        else setCompletion(found);
      }
      return;
    }
    if (event.key === "Enter") {
      // One line only: Kick shows line breaks as spaces.
      event.preventDefault();
      if (!event.shiftKey) void submit();
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="relative">
      {pickerOpen && (
        <EmotePicker
          onPick={insertEmote}
          onClose={() => setPickerOpen(false)}
          notice={
            needsEmoteScope && <TwitchReconnect reason={t("To see your sub emotes here, sign in to Twitch once more and allow it.")} />
          }
        />
      )}
      {sidePickerOpen && <SidePicker onPick={insertLink} onClose={() => setSidePickerOpen(false)} />}
      <ComposerImagePreview draft={draft} onSaveChange={setPendingSave} />
      {!lock && quickBar && <QuickBar onEmote={insertEmote} />}

      {completion && !pickerOpen && (completion.target.kind === "emote" || completion.target.kind === "user") && (
        <Suggestions completion={completion} onAccept={(index) => accept(completion, index)} />
      )}
      {categories.length > 0 && !pickerOpen && <CategorySuggestions categories={categories} active={categoryIndex} onPick={pickCategory} />}
      {completion?.target.kind === "command" && !pickerOpen && (
        <CommandHelp commands={completion.commands} index={completion.index} onAccept={(index) => accept(completion, index)} />
      )}
      {completion?.target.kind === "bot" && !pickerOpen && (
        <BotSuggestions commands={completion.bots} index={completion.index} onAccept={(index) => accept(completion, index)} />
      )}
      {commandUsage && (!completion || completion.target.kind === "value") && categories.length === 0 && !pickerOpen && (
        <CommandUsage
          usage={commandUsage}
          presets={presets}
          active={completion?.target.kind === "value" ? completion.index : -1}
          onPick={pickPreset}
        />
      )}
      {reply && (
        <div data-chat-reply className="mb-1.5 flex items-center gap-2 rounded-lg bg-raised/70 py-1 pr-1 pl-2.5 text-2xs text-fog">
          <CornerUpLeft className="size-3.5 shrink-0 text-signal" />
          <p className="min-w-0 flex-1 truncate">
            {t("Replying to")} <span className="font-semibold text-paper">@{reply.username}</span>
            <span className="text-fog">: {reply.text}</span>
          </p>
          <button
            type="button"
            onClick={cancelReply}
            aria-label={t("Cancel reply")}
            title={t("Cancel reply (Esc)")}
            className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
          >
            <X animateOnHover animateOnTap className="size-3.5" />
          </button>
        </div>
      )}
      <div
        data-chat-composer
        className={cn(
          "relative flex items-end gap-1 rounded-xl border py-1.5 pr-1.5 pl-3.5 transition-[border-color,background-color] duration-150",
          knocking && "motion-safe:animate-[knock_260ms_ease-in-out]",
          lock ? "cursor-not-allowed border-seam bg-ink/40" : "bg-ink/70",
          !lock && (error ? "border-alert/40" : "border-seam hover:border-seam-strong focus-within:border-white/25 focus-within:bg-ink"),
        )}
      >
        {/* Above the box, not under it: it floats over the chat instead of pushing the layout. Keyed, so a new error plays the entry again. */}
        {(error || tooLong) && !lock && (
          <div
            key={tooLong ? "too-long" : error}
            role="alert"
            className="pointer-events-none absolute inset-x-0 bottom-full z-20 mb-2 motion-safe:animate-[error-rise_220ms_var(--ease-out-quick)]"
          >
            <p className="flex items-start gap-2 rounded-lg border border-alert/30 bg-graphite px-3 py-2 text-xs leading-snug text-alert shadow-[var(--shadow-pop)]">
              <CircleAlert className="mt-px size-3.5 shrink-0" />
              <span className="min-w-0">{tooLong ? t("Messages can be up to 500 characters.") : error}</span>
            </p>
          </div>
        )}
        <IdentityButton slug={slug} disabled={lock !== null} />
        <EmoteEditor
          marks={(text) => commandMarks(text, moderation.can)}
          ghosts={(text) => commandGhosts(text, moderation.can, tabbedRef.current)}
          ref={editorRef}
          id={CHAT_INPUT_ID}
          ariaLabel={t("Chat message")}
          placeholder={
            rules.emotesOnly && !moderation.can
              ? t("Emotes only")
              : reply
                ? t("Reply to @{username}", { username: reply.username })
                : t("Send a message")
          }
          empty={draft === ""}
          disabled={lock !== null}
          placeholderContent={lock ? <LockPlaceholder ban={lock} /> : undefined}
          lookup={lookupEmote}
          onChange={onEditorChange}
          onKeyDown={onKeyDown}
          onBlur={() => setCompletion(null)}
          onPasteImage={(file) => void pasteImage(file)}
        />
        {!lock && <RateIndicator sentAt={sentAt} limit={rateLimit} />}
        <button
          type="button"
          data-emote-picker-toggle
          disabled={lock !== null}
          onClick={() => {
            setPickerOpen((open) => !open);
            setSidePickerOpen(false);
          }}
          aria-label={t("Emotes")}
          aria-expanded={pickerOpen}
          title={t("Emotes")}
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-sm transition-colors duration-150",
            pickerOpen ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
            lock && "pointer-events-none opacity-40",
          )}
        >
          <Smile className="size-[18px]" />
        </button>
        <button
          type="button"
          data-sidepicker-toggle
          disabled={lock !== null}
          onClick={() => {
            setSidePickerOpen((open) => !open);
            setPickerOpen(false);
            if (!sidePickerSeen) updateSettings({ sidePickerSeen: true });
          }}
          aria-label={t("SidePicker")}
          aria-expanded={sidePickerOpen}
          title={t("SidePicker")}
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-sm transition-colors duration-150",
            sidePickerOpen ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
            lock && "pointer-events-none opacity-40",
          )}
        >
          <Images
            data-decor-anim
            className={cn("size-[18px]", !sidePickerSeen && "motion-safe:animate-[hint-glow_2.4s_steps(12)_infinite]")}
          />
        </button>
        {!lock && <CommandsButton slug={slug} bots={bots} />}
        <button
          type="submit"
          disabled={!canSend}
          aria-label={t("Send message")}
          className={cn(
            "flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md px-1.5",
            KEY_BASE,
            canSend ? KEY_PRIMARY : KEY_NEUTRAL,
          )}
        >
          {coolingDown ? <Cooldown until={cooldownUntil} /> : <ArrowUp animateOnHover animateOnTap className="size-4" strokeWidth={2.5} />}
        </button>
      </div>
    </form>
  );
}

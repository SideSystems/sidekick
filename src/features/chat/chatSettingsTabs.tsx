import { useState } from "react";
import { BarChart3, BookmarkPlus, Pencil, Send, ShieldCheck, Smile, Type, UserMinus, VolumeX } from "lucide-react";
import { Bell } from "@/components/animate-ui/icons/bell";
import { Clock } from "@/components/animate-ui/icons/clock";
import { MessageSquareText } from "@/components/animate-ui/icons/message-square-text";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { Star } from "@/components/animate-ui/icons/star";
import { Trash2 } from "@/components/animate-ui/icons/trash-2";
import { UserRound } from "@/components/animate-ui/icons/user-round";
import { Button } from "@/components/Button";
import { Select } from "@/components/Select";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import {
  ChoiceSetting,
  CopypastaSection,
  FontSizeSetting,
  HighlightWordsSetting,
  PercentSetting,
  Section,
  SoundSetting,
  TypingSoundSetting,
  StepperSetting,
  Toggle,
} from "@/features/settings/controls";
import { DEFAULT_OVERLAY_LAYOUT, resetSettings, updateSettings, useSettings, type Settings } from "@/features/settings/settings";
import { ModActionPicker } from "./ModActionRow";
import type { SettingsTab } from "@/features/settings/settingsTab";
import { useKickSessionPossible, noKickSessionOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { describeError } from "@/kick/errors";
import { unmuteAccount, useMutedUsers } from "./mutedUsers";
import {
  deleteScheduled,
  saveCopypasta,
  saveScheduled,
  setFriendInfo,
  toggleFriend,
  useChatPrefs,
  type ScheduledMessage,
} from "./chatPrefs";
import { sendThroughComposer } from "./composerBus";
import { IdentitySettings } from "./IdentitySettings";
import { useLiveChat } from "./liveChat";
import { INTERVALS, intervalLabel, maxOffset, nextSlot, slotLabel } from "./scheduleSlots";
import { t, tn } from "@/i18n";
import { EmotePicture } from "@/features/emotes/EmoteImage";

/** The chat tabs of the settings dialog (also opened from the gear in the chat header). */
export const CHAT_TABS: SettingsTab[] = [
  {
    id: "identity",
    get label() {
      return t("Chat identity");
    },
    icon: UserRound,
    get description() {
      return t("Which badges show next to your name and the colour of it, as in kick.com's chat settings.");
    },
    render: () => <IdentitySettings />,
  },
  {
    id: "messages",
    get label() {
      return t("Messages & layout");
    },
    icon: MessageSquareText,
    get description() {
      return t("How messages look, where the chat sits, the fullscreen overlay and combos.");
    },
    render: () => (
      <>
        <Section title={t("Messages")}>
          <Toggle setting="chatTimestamps" label={t("Timestamps")} />
          <FontSizeSetting />
          <Toggle setting="smoothMessages" label={t("Smooth messages")} hint={t("New messages fade in instead of popping up")} />
          <ChoiceSetting
            setting="eventStyle"
            label={t("Event style")}
            hint={t(
              "Subs, gifts, Kicks, rewards and raids. Volume: a box as loud as the event is big. Marker: no boxes, bigger type with a highlighter. Minimal: plain lines.",
            )}
            options={[
              { value: "volume", label: "Volume" },
              { value: "marker", label: "Marker" },
              { value: "minimal", label: "Minimal" },
            ]}
          />
          <Toggle
            setting="eventConfetti"
            label={t("Confetti for big events")}
            hint={t("Raids, large gifts, long resubs and big Kicks gifts. Not in the minimal style.")}
          />
          <Toggle
            setting="kicksInChat"
            label={t("Kicks gifts in chat")}
            hint={t("A card for each gift of Kicks; turn it off if they flood the chat")}
          />
          <Toggle
            setting="showDeletedMessages"
            label={t("Show deleted messages")}
            hint={t("Deleted messages stay in chat, struck through and marked, instead of being replaced by a notice")}
          />
          <Toggle setting="sidekickBadges" label={t("SideKick badges")} hint={t("Show SideKick Dev, Staff and Partner badges in chat")} />
          <Toggle
            setting="supporterLooks"
            label={t("Supporter hearts & looks")}
            hint={t("Hearts, painted names and cards of people who support SideKick")}
          />
          <ChoiceSetting
            setting="chatImages"
            label={t("Images in chat")}
            hint={t("Links to imgur, ctrlv, kappalol, Tenor, Giphy, Reddit, Discord and Twitter media")}
            options={[
              { value: "show", label: "Show" },
              { value: "blur", label: t("Blur until hover") },
              { value: "off", label: t("Links only") },
            ]}
          />
          <UploaderSettings />
          <Toggle
            setting="chatLinkTitles"
            label={t("Titles and icons in links")}
            hint={t(
              "Chips for web links show the page's title and icon. This makes your computer contact the linked site, so whoever posted the link can see your IP address.",
            )}
          />
          <Toggle
            setting="rateIndicator"
            label={t("Rate limit counter")}
            hint={t("Messages left before Kick's limit (5 per 5 s, 10 for mods), next to the send button")}
          />
        </Section>
        <Section title={t("Layout")}>
          <Toggle
            setting="chatBackground"
            label={t("Chat background")}
            hint={t("Off: the messages sit straight on the page, without a card around them")}
          />
          <ChoiceSetting
            setting="chatPlace"
            label={t("Chat position")}
            hint={t("Automatic puts the chat under the video when the window is taller than wide, as on a rotated monitor")}
            options={[
              { value: "auto", label: t("Automatic") },
              { value: "side", label: t("Beside the video") },
              { value: "below", label: t("Under the video") },
            ]}
          />
          <StepperSetting
            setting="chatWidth"
            label={t("Chat width")}
            hint={t("You can also drag the edge of the chat")}
            min={280}
            max={560}
            step={10}
            unit="px"
          />
        </Section>
        <Section title={t("Over fullscreen video")}>
          <Toggle setting="fullscreenChat" label={t("Chat over fullscreen video")} hint={t("Alt+C toggles it while in fullscreen")} />
          <PercentSetting setting="fullscreenChatOpacity" label={t("Overlay background")} />
          <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
            <span className="flex flex-col gap-0.5">
              {t("Overlay position and size")}
              <span className="text-2xs text-fog">{t("Drag it by its top edge, resize it from the bottom corners")}</span>
            </span>
            <Button size="sm" variant="ghost" onClick={() => updateSettings({ fullscreenChatLayout: DEFAULT_OVERLAY_LAYOUT })}>
              {t("Reset")}
            </Button>
          </div>
        </Section>
        <Section title={t("Combos")}>
          <Toggle setting="comboCounter" label={t("Combo counter")} hint={t("Shows ×N when 3 or more people send the same emote")} />
          <Toggle setting="flyingEmotes" label={t("Flying emotes")} hint={t("Copies of a combo's emote float up over the chat")} />
          <StepperSetting
            setting="flyingEmotesThreshold"
            label={t("People needed")}
            hint={t("Different people sending the emote before it starts flying")}
            min={2}
            max={10}
          />
        </Section>
      </>
    ),
  },
  {
    id: "moderation",
    label: "Moderation",
    icon: ShieldCheck,
    get description() {
      return t("For channels you moderate: quick actions on messages, mod shortcuts and commands.");
    },
    render: () => (
      <>
        <Section title={t("Messages")}>
          <Toggle
            setting="modQuickActions"
            label={t("Quick actions on messages")}
            hint={t("Pin, timeout, ban and delete icons on a message when you hover it · Right-click the timeout icon for other lengths")}
          />
          <ChoiceSetting
            setting="modActionsPlace"
            label={t("Position of quick actions")}
            hint={t("Above the message they leave its text readable; in the row they cover its end")}
            options={[
              { value: "above", label: "Above the message" },
              { value: "row", label: "In the message row" },
            ]}
          />
          <Toggle
            setting="modShortcuts"
            label={t("Mod shortcuts")}
            hint={t("Click a name with Shift to delete the message, Ctrl to time the user out, Ctrl+Shift to ban (as on kick.com)")}
          />
        </Section>
        <Section title={t("Mod actions in chat")}>
          <ModActionsInChat />
        </Section>
        <Section title={t("Timeout")}>
          <StepperSetting
            setting="quickTimeoutMinutes"
            label={t("Quick timeout length")}
            hint={t("What a click on the timeout icon or Ctrl+click on a name does, and /timeout without a length")}
            min={1}
            max={10_080}
            step={5}
            unit="min"
          />
        </Section>
        <Section title={t("Commands")}>
          <p className="text-xs leading-relaxed text-fog">
            {t("Type these in the message box of a channel you moderate (they never reach chat):")}
          </p>
          <ul className="flex flex-col gap-1.5 font-mono text-2xs text-mist">
            <li>{t("/timeout user [10m] [reason]")}</li>
            <li>{t("/ban user [reason]")}</li>
            <li>{t("/unban user · /untimeout user")}</li>
            <li>{t("/delete user")}</li>
            <li>{t("/clear")}</li>
          </ul>
        </Section>
        <ModerationResetSection />
      </>
    ),
  },
  {
    id: "typing",
    label: "Typing",
    icon: Type,
    get description() {
      return t("Emote suggestions while you type and the quick emote bar above the message box.");
    },
    render: () => (
      <>
        <Section title={t("Emote suggestions")}>
          <ChoiceSetting
            setting="emoteSuggestions"
            label={t("Show suggestions")}
            hint={t("Tab completes the word at the cursor in every mode")}
            options={[
              { value: "typing", label: t("While typing") },
              { value: "colon", label: t("After :") },
              { value: "off", label: "Off" },
            ]}
          />
          <ChoiceSetting
            setting="suggestionKeys"
            label={t("Choosing a suggestion")}
            hint={t("Arrows: ↑↓ move, Tab picks. Tab: Tab (Shift+Tab back) moves, Enter picks, arrows keep browsing sent messages")}
            options={[
              { value: "arrows", label: "Arrows" },
              { value: "tab", label: "Tab" },
            ]}
          />
          <Toggle setting="enterSelectsSuggestion" label={t("Enter picks the suggestion")} hint={t("Off: Enter always sends, Tab picks")} />
          <Toggle
            setting="emoteReplaceOnSpace"
            label={t("Replace only after space")}
            hint={t("Otherwise an emote name turns into the emote as soon as no other emote starts with it")}
          />
        </Section>
        <Section title={t("Message box")}>
          <Toggle
            setting="smoothCaret"
            label={t("Smooth caret")}
            hint={t("A caret that glides as you type and pulses softly · Off: the browser's normal caret")}
          />
          <Toggle
            setting="typingSound"
            label={t("Typing sound")}
            hint={t("A soft key sound for each letter · Space, Enter and Backspace sound lower")}
          />
          <TypingSoundSetting />
        </Section>
        <Section title={t("Quick emote bar")}>
          <Toggle setting="quickEmotes" label={t("Show the quick emote bar")} />
          <Toggle
            setting="showFavoriteQuickEmotes"
            label={t("Favourites row")}
            hint={t("Ctrl+click or right-click an emote in the picker to favourite it")}
          />
          <StepperSetting
            setting="quickBarRows"
            label={t("Rows")}
            hint={t("The bar wraps into this many rows; what doesn't fit is cut off")}
            min={1}
            max={4}
          />
          <Toggle setting="showFrequentQuickEmotes" label={t("Most used emotes")} hint={t("Your most used emotes, after the favourites")} />
          <StepperSetting
            setting="quickEmoteCount"
            label={t("How many most used")}
            hint={t("Up to this many of your most used emotes")}
            min={1}
            max={20}
          />
          <Toggle
            setting="sendOnQuickClick"
            label={t("Send on click")}
            hint={t("Clicking a quick emote sends it right away · Shift+click adds it to the message")}
          />
          <StepperSetting
            setting="ctrlClickRepeat"
            label={t("Ctrl+click repeat")}
            hint={t("How many times Ctrl+click sends an emote")}
            min={2}
            max={20}
            unit="×"
          />
        </Section>
      </>
    ),
  },
  {
    id: "highlights",
    label: "Highlights",
    icon: Bell,
    get description() {
      return t("Mentions and words you don't want to miss.");
    },
    render: () => (
      <>
        <Section title={t("Mentions")}>
          <Toggle setting="mentionHighlight" label={t("Highlight mentions")} />
          <Toggle setting="mentionSound" label={t("Mention sound")} />
          <SoundSetting kind="mention" label={t("Sound")} />
        </Section>
        <Section title={t("Highlight words")}>
          <HighlightWordsSetting />
          <Toggle setting="highlightSound" label={t("Highlight sound")} />
          <SoundSetting kind="highlight" label={t("Sound")} />
        </Section>
      </>
    ),
  },
  {
    id: "emotes",
    label: "7TV",
    icon: Smile,
    get description() {
      return t("Emotes and cosmetics from 7TV.");
    },
    render: () => (
      <>
        <Section title={t("7TV")}>
          <Toggle setting="emotes7tv" label={t("7TV emotes")} hint={t("Global and the channel's set")} />
          <Toggle
            setting="emoteHighQuality"
            label={t("Sharp emotes")}
            hint={t("Loads the largest size of 7TV emotes so enlarged ones aren't blurry · uses more data")}
          />
          <Toggle setting="sevenTvCosmetics" label={t("Name paints & badges")} hint={t("Gradient names and badges of 7TV users")} />
          <Toggle
            setting="preferSevenTv"
            label={t("Prefer 7TV name paints")}
            hint={t("When someone has both a 7TV paint and a SideKick look")}
          />
          <Toggle setting="sevenTvPersonalEmotes" label={t("Personal emotes")} hint={t("Emotes 7TV supporters can use in every channel")} />
        </Section>
      </>
    ),
  },
];

function UploaderSettings() {
  const preset = useSettings((s) => s.uploaderPreset);
  const customUrl = useSettings((s) => s.uploaderCustomUrl);
  const customField = useSettings((s) => s.uploaderCustomField);
  const customHeader = useSettings((s) => s.uploaderCustomHeader);
  const customJsonPath = useSettings((s) => s.uploaderCustomJsonPath);

  return (
    <div className="flex flex-col gap-2.5 pt-1">
      <ChoiceSetting
        setting="uploaderPreset"
        label={t("Media uploader")}
        hint={
          preset === "kappalol"
            ? t("kappalol.com uploads photos, animated GIFs and videos (up to 50 MB) when you paste or drop them into chat.")
            : preset === "ctrlv"
              ? t("ctrlv.cz uploads screenshots and static images as PNG.")
              : t("Multipart HTTPS endpoint (ShareX / Chatterino style) for pasted or dropped images and videos.")
        }
        options={[
          { value: "kappalol", label: "kappalol.com" },
          { value: "ctrlv", label: "ctrlv.cz" },
          { value: "custom", label: t("Custom") },
        ]}
      />
      {preset === "custom" && (
        <div className="flex flex-col gap-2 rounded-lg bg-ink/50 p-3 ring-1 ring-white/[0.06]">
          <label className="flex flex-col gap-1 text-2xs text-fog">
            <span>{t("Upload URL (https://)")}</span>
            <input
              type="url"
              value={customUrl}
              onChange={(e) => updateSettings({ uploaderCustomUrl: e.target.value })}
              placeholder="https://kappalol.com/api/upload"
              className="h-8 rounded-md border border-seam bg-graphite px-2.5 text-xs text-paper outline-none focus:border-signal"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-2xs text-fog">
              <span>{t("Form field")}</span>
              <input
                type="text"
                value={customField}
                onChange={(e) => updateSettings({ uploaderCustomField: e.target.value })}
                placeholder="file"
                className="h-8 rounded-md border border-seam bg-graphite px-2.5 text-xs text-paper outline-none focus:border-signal"
              />
            </label>
            <label className="flex flex-col gap-1 text-2xs text-fog">
              <span>{t("JSON path to link")}</span>
              <input
                type="text"
                value={customJsonPath}
                onChange={(e) => updateSettings({ uploaderCustomJsonPath: e.target.value })}
                placeholder="link"
                className="h-8 rounded-md border border-seam bg-graphite px-2.5 text-xs text-paper outline-none focus:border-signal"
              />
            </label>
          </div>
          <label className="flex flex-col gap-1 text-2xs text-fog">
            <span>{t("Optional header (Header-Name: value)")}</span>
            <input
              type="text"
              value={customHeader}
              onChange={(e) => updateSettings({ uploaderCustomHeader: e.target.value })}
              placeholder="Authorization: Bearer ..."
              className="h-8 rounded-md border border-seam bg-graphite px-2.5 text-xs text-paper outline-none focus:border-signal"
            />
          </label>
        </div>
      )}
    </div>
  );
}

/** Personal lists and chat tools. They hold your own data rather than settings. */
export const LIST_TABS: SettingsTab[] = [
  {
    id: "friends",
    label: "Friends",
    icon: Star,
    get description() {
      return t("People you starred, with your nickname and note for them. Add friends from their user card too.");
    },
    render: () => <FriendsTab />,
  },
  {
    id: "muted",
    get label() {
      return t("Muted users");
    },
    icon: VolumeX,
    get description() {
      return t("People you muted: their messages stay out of every chat. The list is your kick.com one, so it is the same on the website.");
    },
    render: () => <MutedTab />,
  },
  {
    id: "copypastas",
    label: "Copypastas",
    icon: Sparkles,
    get description() {
      return t("Saved messages; pinned ones show above the message box. Click one there to send it.");
    },
    render: () => <CopypastaSection />,
  },
  {
    id: "scheduled",
    label: "Scheduled",
    icon: Clock,
    description: "Messages sent on the clock (every full hour, every half hour…) while the channel's chat is open.",
    render: () => <ScheduledTab />,
  },
  {
    id: "stats",
    get label() {
      return t("Channel stats");
    },
    icon: BarChart3,
    get description() {
      return t("What chat has been up to since you opened this channel.");
    },
    render: () => <StatsTab />,
  },
];

const SHORTCUTS: Array<{ group: string; keys: Array<[string[], string]> }> = [
  {
    get group() {
      return t("Message box");
    },
    keys: [
      [["Enter"], "Send"],
      [["Tab"], "Complete the emote at the cursor"],
      [["↑", "↓"], "Message history · move in suggestions"],
      [["Esc"], "Close suggestions · cancel a reply"],
      [["Alt", "E"], "Emote picker"],
      [["Ctrl", "click"], "Quick emote: send it several times"],
    ],
  },
  {
    get group() {
      return t("Chat messages");
    },
    keys: [
      [["Shift", "click message"], "Reply to the message"],
      [["Ctrl", "click message"], 'Copy the message as "name: text"'],
    ],
  },
  {
    group: "Chat, for moderators",
    keys: [
      [["Shift", "click name"], "Delete the message"],
      [["Ctrl", "click name"], "Time the user out"],
      [["Ctrl", "Shift", "click name"], "Ban the user"],
      [["/"], "Commands: /timeout /ban /unban /delete /clear"],
    ],
  },
];

/** The chat's keys and clicks; the app's own shortcuts can be changed (HotkeySettings). */
export function ShortcutsTab() {
  return SHORTCUTS.map(({ group, keys }) => (
    <Section key={group} title={group}>
      {keys.map(([combo, label]) => (
        <div key={label} className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
          {t(label)}
          <span className="flex shrink-0 gap-1">
            {combo.map((key) => (
              <kbd
                key={key}
                className="min-w-6 rounded-md border border-seam-strong bg-ink px-1.5 py-0.5 text-center font-mono text-2xs text-paper"
              >
                {key}
              </kbd>
            ))}
          </span>
        </div>
      ))}
    </Section>
  ));
}

const INPUT =
  "h-9 min-w-0 rounded-lg border border-seam bg-ink px-3 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line";

function FriendsTab() {
  const friends = useChatPrefs((s) => s.friends);
  const [name, setName] = useState("");
  const add = () => {
    const username = name.trim().replace(/^@/, "");
    if (/^[\w-]{1,25}$/.test(username) && !friends.includes(username.toLowerCase())) toggleFriend(username);
    setName("");
  };
  return (
    <>
      <Section title={t("How friends look in chat")}>
        <ChoiceSetting
          setting="friendStyle"
          label={t("Style")}
          options={[
            { value: "badge", label: "Badge" },
            { value: "highlight", label: "Highlight" },
            { value: "both", label: "Both" },
            { value: "stars", label: "★ Stars" },
          ]}
        />
      </Section>
      <Section title={friends.length ? tn(friends.length, "{count} friend", "{count} friends") : t("No friends yet")}>
        {friends.length > 0 && (
          <ul className="flex flex-col gap-1.5">
            {friends.map((friend) => (
              <FriendRow key={friend} username={friend} />
            ))}
          </ul>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("Username")}
            aria-label={t("Friend's username")}
            className={cn(INPUT, "flex-1")}
          />
          <Button size="sm" type="submit" disabled={!name.trim()}>
            {t("Add friend")}
          </Button>
        </form>
      </Section>
    </>
  );
}

function FriendRow({ username }: { username: string }) {
  const info = useChatPrefs((s) => s.friendInfo[username]);
  const [nickname, setNickname] = useState(info?.nickname ?? "");
  const [note, setNote] = useState(info?.note ?? "");
  const save = () => setFriendInfo(username, { nickname, note });
  return (
    <li className="flex flex-col gap-2 rounded-lg bg-ink/60 p-2.5">
      <div className="flex items-center gap-2 text-xs text-paper">
        <Star animateOnHover animateOnTap className="size-3 fill-[#f5c518] text-[#f5c518]" />
        <span className="flex-1 font-semibold">{username}</span>
        <button
          type="button"
          onClick={() => toggleFriend(username)}
          aria-label={t("Remove {username}", { username: username })}
          title={t("Remove friend")}
          className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-alert"
        >
          <UserMinus className="size-3.5" />
        </button>
      </div>
      <div className="flex gap-2">
        <input
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          onBlur={save}
          maxLength={25}
          placeholder={t("Nickname")}
          aria-label={t("Nickname for {username}", { username: username })}
          className={cn(INPUT, "h-8 w-36")}
        />
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onBlur={save}
          maxLength={300}
          placeholder={t("Note (shown on hover)")}
          aria-label={t("Note for {username}", { username: username })}
          className={cn(INPUT, "h-8 flex-1")}
        />
      </div>
    </li>
  );
}

function MutedTab() {
  const signedIn = useKickSession((s) => s.status === "connected");
  const kickSessionPossible = useKickSessionPossible();
  const users = useMutedUsers((s) => s.users);
  const [error, setError] = useState<string | null>(null);
  if (!signedIn) {
    return (
      <Section title={t("Muted users")}>
        <p className="text-xs text-fog">
          {kickSessionPossible
            ? t("Sign in to kick.com (Account) to see and change the people you muted. Mute someone from their card in chat.")
            : noKickSessionOnLinuxHint()}
        </p>
      </Section>
    );
  }
  return (
    <Section title={users.length ? t("{length} muted", { length: users.length }) : t("Nobody muted")}>
      {users.length === 0 && (
        <p className="text-xs text-fog">{t("Open someone's card in chat and press Mute to leave their messages out.")}</p>
      )}
      {users.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {users.map((user) => (
            <li key={user.id} className="flex items-center gap-2 rounded-lg bg-ink/60 px-2.5 py-2 text-xs text-paper">
              <VolumeX className="size-3 text-fog" />
              <span className="flex-1 truncate font-semibold">{user.username}</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setError(null);
                  void unmuteAccount(user).catch((e: unknown) => setError(describeError(e)));
                }}
              >
                {t("Unmute")}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-xs text-alert">{error}</p>}
    </Section>
  );
}

function StatsTab() {
  const stats = useLiveChat((s) => s.stats);
  const slug = useLiveChat((s) => s.slug);
  const now = useNow();
  if (!stats || !slug) return <p className="text-xs text-fog">{t("Open a channel to see its chat stats.")}</p>;
  const snap = stats.snapshot();
  const minutes = Math.max(1, Math.floor((now - snap.startedAt) / 60_000));
  const tiles: Array<[string, string]> = [
    ["Messages", formatViewers(snap.messages)],
    [t("Per minute"), (snap.messages / minutes).toFixed(1)],
    ["Chatters", formatViewers(snap.chatters)],
    [t("Emotes used"), formatViewers(snap.emoteUses)],
  ];
  return (
    <>
      <p className="-mt-1 text-xs text-fog">
        {slug} {t("· since")} {minutes} {minutes === 1 ? t("minute") : t("minutes")} {t("ago")}
      </p>
      <div className="grid grid-cols-4 gap-2">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-raised/50 p-3 ring-1 ring-white/[0.04]">
            <p className="font-mono text-lg font-semibold text-paper tabular">{value}</p>
            <p className="text-2xs text-fog">{t(label)}</p>
          </div>
        ))}
      </div>
      {snap.bestCombo && (
        <Section title={t("Best combo")}>
          <div className="flex items-center gap-3 text-[0.8125rem] text-mist">
            <EmotePicture url={snap.bestCombo.emote.url} alt={snap.bestCombo.emote.name} className="h-8 w-auto" />
            <span className="font-semibold text-paper">{snap.bestCombo.emote.name}</span>
            <span className="font-mono text-signal tabular">×{snap.bestCombo.count}</span>
          </div>
        </Section>
      )}
      <Section title={t("Top emotes")}>
        {snap.top.length === 0 ? (
          <p className="text-xs text-fog">{t("No emotes yet.")}</p>
        ) : (
          <ol className="flex flex-col gap-1">
            {snap.top.map(({ emote, count }, i) => (
              <li key={emote.name} className="flex items-center gap-3 text-[0.8125rem]">
                <span className="w-5 text-right font-mono text-2xs text-fog tabular">{i + 1}</span>
                <span className="flex w-10 justify-center">
                  <EmotePicture url={emote.url} alt="" box={{ width: 40, height: 28 }} className="max-h-7 max-w-10 object-contain" />
                </span>
                <span className="min-w-0 flex-1 truncate text-paper">{emote.name}</span>
                <span className="font-mono text-xs text-mist tabular">{count}×</span>
              </li>
            ))}
          </ol>
        )}
      </Section>
    </>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (ts: number) => {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

function ScheduledTab() {
  const scheduled = useChatPrefs((s) => s.scheduled);
  const liveSlug = useLiveChat((s) => s.slug);
  const now = useNow();
  const [editing, setEditing] = useState<ScheduledMessage | null>(null);
  const [text, setText] = useState("");
  const [every, setEvery] = useState(60);
  const [offset, setOffset] = useState(0);
  const [channel, setChannel] = useState(liveSlug ?? "");

  const reset = () => {
    setEditing(null);
    setText("");
    setEvery(60);
    setOffset(0);
    setChannel(liveSlug ?? "");
  };
  const edit = (m: ScheduledMessage) => {
    setEditing(m);
    setText(m.text);
    setEvery(m.every);
    setOffset(m.offset);
    setChannel(m.channel);
  };
  const valid = text.trim().length > 0 && /^[\w-]{1,40}$/.test(channel.trim());
  const submit = () => {
    if (!valid) return;
    saveScheduled({
      id: editing?.id,
      text,
      every,
      offset: Math.min(offset, maxOffset(every)),
      channel: channel.trim(),
      enabled: editing?.enabled ?? true,
    });
    reset();
  };

  return (
    <>
      <Section title={editing ? t("Edit scheduled message") : t("New scheduled message")}>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={500}
          rows={2}
          placeholder={t("Message")}
          aria-label={t("Message")}
          className={cn(INPUT, "h-auto resize-none py-2")}
        />
        <div className="flex flex-wrap items-center gap-2 text-xs text-mist">
          <Select
            value={every}
            options={INTERVALS.map((m) => ({ value: m, label: intervalLabel(m) }))}
            onChange={setEvery}
            label={t("Repeat")}
          />
          <span className="flex items-center gap-1.5">
            {t("minute")}
            <Select
              value={Math.min(offset, maxOffset(every))}
              options={Array.from({ length: maxOffset(every) + 1 }, (_, m) => ({ value: m, label: `:${pad(m)}`, text: pad(m) }))}
              onChange={setOffset}
              label={t("Minute past the hour")}
            />
          </span>
          <label className="flex items-center gap-1.5">
            {t("in")}
            <input
              value={channel}
              onChange={(e) => setChannel(e.target.value)}
              placeholder={t("channel")}
              aria-label={t("Channel")}
              className={cn(INPUT, "h-8 w-32")}
            />
          </label>
        </div>
        <p className="text-2xs text-fog">
          {intervalLabel(every)} {slotLabel(every, Math.min(offset, maxOffset(every)))} {t("· next at")}{" "}
          {clock(nextSlot({ every, offset: Math.min(offset, maxOffset(every)) }, now))}
        </p>
        <div className="flex justify-end gap-2">
          {editing && (
            <Button size="sm" variant="ghost" onClick={reset}>
              {t("Cancel")}
            </Button>
          )}
          <Button size="sm" onClick={submit} disabled={!valid}>
            {editing ? t("Save") : t("Schedule")}
          </Button>
        </div>
      </Section>
      <Section title={scheduled.length ? t("Scheduled") : t("Nothing scheduled")}>
        {scheduled.length === 0 && (
          <p className="text-xs text-fog">{t("Messages are sent only while that channel's chat is open in the app.")}</p>
        )}
        <ul className="flex flex-col gap-1.5">
          {scheduled.map((m) => (
            <li key={m.id} className={cn("flex items-start gap-3 rounded-lg bg-ink/60 px-3 py-2", !m.enabled && "opacity-60")}>
              <div className="min-w-0 flex-1">
                <p className="line-clamp-2 text-xs break-words text-paper">{m.text}</p>
                <p className="mt-0.5 text-2xs text-fog">
                  {m.channel} · {intervalLabel(m.every)} {slotLabel(m.every, m.offset)}
                  {m.enabled && t(" · next {v1}", { v1: clock(nextSlot(m, now)) })}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={m.enabled}
                aria-label={m.enabled ? t("Pause") : t("Resume")}
                title={m.enabled ? t("Pause") : t("Resume")}
                onClick={() => saveScheduled({ ...m, enabled: !m.enabled })}
                className={cn(
                  "relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition-colors",
                  m.enabled ? "bg-signal" : "bg-seam-strong",
                )}
              >
                <span
                  className={cn(
                    "absolute top-[3px] left-[3px] size-3.5 rounded-full transition-transform",
                    m.enabled ? "translate-x-4 bg-signal-ink" : "bg-mist",
                  )}
                />
              </button>
              <button
                type="button"
                // The composer of the open chat sends it, so only that channel's messages can go now.
                disabled={m.channel !== liveSlug?.toLowerCase()}
                onClick={() => sendThroughComposer(m.text)}
                aria-label={t("Send now")}
                title={
                  m.channel === liveSlug?.toLowerCase() ? t("Send now") : t("Open {channel}'s chat to send it now", { channel: m.channel })
                }
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-fog"
              >
                <Send className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!useChatPrefs.getState().copypastas.some((c) => c.text === m.text.trim()))
                    saveCopypasta({ title: "", text: m.text, pinned: false });
                }}
                aria-label={t("Save as copypasta")}
                title={t("Save as copypasta")}
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
              >
                <BookmarkPlus className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => edit(m)}
                aria-label={t("Edit")}
                title={t("Edit")}
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
              >
                <Pencil className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={() => deleteScheduled(m.id)}
                aria-label={t("Delete")}
                title={t("Delete")}
                className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-alert"
              >
                <Trash2 animateOnHover animateOnTap className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}

/** Everything the chat settings dialog controls; "Reset" puts these back. */
const CHAT_SETTING_KEYS: Array<keyof Settings> = [
  "chatTimestamps",
  "chatFontSize",
  "chatImages",
  "chatLinkTitles",
  "chatBackground",
  "smoothMessages",
  "eventStyle",
  "eventConfetti",
  "rateIndicator",
  "comboCounter",
  "flyingEmotes",
  "flyingEmotesThreshold",
  "emoteSuggestions",
  "enterSelectsSuggestion",
  "suggestionKeys",
  "emoteReplaceOnSpace",
  "smoothCaret",
  "typingSound",
  "typingSoundId",
  "typingVolume",
  "quickEmotes",
  "showFavoriteQuickEmotes",
  "showFrequentQuickEmotes",
  "quickBarRows",
  "quickEmoteCount",
  "sendOnQuickClick",
  "ctrlClickRepeat",
  "mentionHighlight",
  "mentionSound",
  "mentionSoundId",
  "mentionVolume",
  "highlightWords",
  "highlightSound",
  "highlightSoundId",
  "highlightVolume",
  "friendStyle",
  "emotes7tv",
  "emoteHighQuality",
  "sevenTvCosmetics",
  "preferSevenTv",
  "sevenTvPersonalEmotes",
  "sidekickBadges",
  "supporterLooks",
  "uploaderPreset",
  "uploaderCustomUrl",
  "uploaderCustomField",
  "uploaderCustomHeader",
  "uploaderCustomJsonPath",
  "audioModeQuality",
  "chatWidth",
  "chatPlace",
  "chatShare",
  "fullscreenChat",
  "fullscreenChatOpacity",
  "fullscreenChatLayout",
];

/** Bottom of the Moderation tab: its own settings back to their defaults. */
function ModActionsInChat() {
  const hidden = useSettings((s) => s.modActionsHidden);
  return (
    <div className="flex flex-col gap-2 text-[0.8125rem] text-mist">
      <span className="text-2xs text-fog">
        {t(
          "What the moderators do shows in the chat as a card. Choose which kinds. Where you aren't a moderator, only bans and timeouts show, without who gave them.",
        )}
      </span>
      <ModActionPicker hidden={hidden} onChange={(next) => updateSettings({ modActionsHidden: next })} />
    </div>
  );
}

function ModerationResetSection() {
  return (
    <Section title={t("Reset")}>
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex flex-col gap-0.5">
          {t("Reset moderation settings")}
          <span className="text-2xs text-fog">{t("Quick actions, shortcuts and the quick timeout length")}</span>
        </span>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => resetSettings(["modQuickActions", "modActionsPlace", "modShortcuts", "quickTimeoutMinutes", "modActionsHidden"])}
        >
          {t("Reset")}
        </Button>
      </div>
    </Section>
  );
}

/** Bottom of the Chat tab. */
export function ResetChatSection() {
  const [confirm, setConfirm] = useState(false);
  return (
    <Section title={t("Reset")}>
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex flex-col gap-0.5">
          {t("Reset chat settings")}
          <span className="text-2xs text-fog">{t("Favourites, friends, copypastas, scheduled messages and emote usage are kept")}</span>
        </span>
        {confirm ? (
          <span className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              {t("Cancel")}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                resetSettings(CHAT_SETTING_KEYS);
                setConfirm(false);
              }}
            >
              {t("Reset")}
            </Button>
          </span>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
            {t("Reset…")}
          </Button>
        )}
      </div>
    </Section>
  );
}

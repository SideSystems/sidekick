import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { MonitorPlay, Radio } from "lucide-react";
import { openExternal } from "@/lib/open";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { sendTestNotification } from "@/features/notifications/notifications";
import { ChoiceSetting, FontSizeSetting, HighlightWordsSetting, StepperSetting, Toggle } from "@/features/settings/controls";
import { BRAND_ICONS } from "@/features/settings/AboutHero";
import { DEVELOPER } from "@/app/developer";
import { checkOnboarding, closeOnboarding, useOnboarding } from "./onboarding";
import {
  AccountsStage,
  ChatStage,
  DoneStage,
  EventsStage,
  GemsStage,
  NotifyStage,
  PeopleStage,
  PlayerStage,
  WelcomeStage,
} from "./OnboardingStages";
import { PlatformAccounts } from "@/features/auth/PlatformAccounts";
import { WizardShell, useWizard, type WizardStep } from "@/features/wizard/WizardShell";
import { openSideChat } from "@/features/sidechat/sidechat";
import { BenefitsStage } from "@/features/partners/PartnerStages";
import { openPartnerWizard } from "@/features/partners/partnerWizardStore";
import { RoleStage, SideChatStage } from "./StreamerStages";
import { THEME_STEP } from "./ThemeStep";
import { clampIndex, onboardingStepIds, type Role } from "./role";
import { t } from "@/i18n";

type Step = WizardStep;

/** The settings of a step, in the app's own controls, on a card. */
function Card({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3.5 rounded-xl bg-raised/50 p-4 ring-1 ring-white/[0.05]">{children}</div>;
}

/** Who made the app, in their own words: the welcome step's signature. */
function MadeBy() {
  return (
    <figure className="relative mt-auto flex flex-col gap-3 overflow-hidden rounded-2xl border border-seam bg-raised/40 p-4">
      <span aria-hidden className="absolute -top-3 right-4 font-display text-[5rem] leading-none font-semibold text-signal/10 select-none">
        &rdquo;
      </span>
      <blockquote className="relative text-[0.8125rem] leading-relaxed text-paper">{DEVELOPER.tagline}</blockquote>
      <figcaption className="relative flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center gap-2.5">
          <Avatar src={DEVELOPER.avatarUrl} name={DEVELOPER.name} size={36} />
          <span className="flex flex-col leading-tight">
            <span className="text-[0.8125rem] font-semibold text-paper">{DEVELOPER.name}</span>
            <span className="text-2xs text-fog">{t("Made SideKick")}</span>
          </span>
        </span>
        <span className="ml-auto flex gap-1.5">
          {DEVELOPER.links.map((link) => (
            <Button key={link.url} size="sm" onClick={() => void openExternal(link.url)}>
              <svg
                viewBox={BRAND_ICONS[link.icon].viewBox}
                fill="currentColor"
                aria-hidden
                className={link.icon === "kick" ? "h-3 w-auto text-signal" : "size-3.5"}
              >
                <path d={BRAND_ICONS[link.icon].path} />
              </svg>
              {t(link.label)}
            </Button>
          ))}
        </span>
      </figcaption>
    </figure>
  );
}

const STEPS: Step[] = [
  {
    id: "welcome",
    label: "Welcome",
    eyebrow: "Welcome",
    title: ["Make SideKick ", "yours", ""],
    text: "A short tour of the things you can set up, so you know they are there. It takes about two minutes, and everything can be changed later in Settings.",
    footer: <MadeBy />,
    stage: <WelcomeStage />,
  },
  {
    id: "player",
    label: "Player",
    eyebrow: "Player",
    title: ["Watch the way you ", "like", ""],
    text: "SideKick plays streams in its own player, which gives you more say than the website does.",
    controls: (
      <Card>
        <Toggle setting="autoplay" label={t("Start streams automatically")} hint={t("Open a channel and it plays at once")} />
        <Toggle setting="lowLatency" label={t("Low latency")} hint={t("Closer to live, may rebuffer more")} />
        <Toggle
          setting="latencyReducer"
          label={t("Catch up with the stream")}
          hint={t("Plays a little faster whenever you fall behind, so latency can drop well under a second")}
        />
        <Toggle setting="ambient" label={t("Ambient glow")} hint={t("A soft glow behind the video, in its colours")} />
        <Toggle setting="showLatency" label={t("Show stream latency above chat")} />
      </Card>
    ),
    stage: <PlayerStage />,
  },
  {
    id: "chat",
    label: "Chat",
    eyebrow: "Chat",
    title: ["A chat that reads ", "better", ""],
    get text() {
      return t("Real 7TV emotes, readable text and smooth messages. What you change shows on the right straight away.");
    },
    controls: (
      <Card>
        <Toggle setting="emotes7tv" label={t("7TV emotes")} hint={t("Global and the channel's set, shown as pictures")} />
        <Toggle setting="sevenTvPersonalEmotes" label={t("Personal emotes")} hint={t("Emotes 7TV supporters can use in every channel")} />
        <Toggle setting="sevenTvCosmetics" label={t("Name paints & badges")} hint={t("Gradient names and badges of 7TV users")} />
        <Toggle setting="chatTimestamps" label={t("Timestamps")} />
        <FontSizeSetting />
        <Toggle setting="smoothMessages" label={t("Smooth messages")} hint={t("New messages fade in instead of popping up")} />
        <Toggle
          setting="showDeletedMessages"
          label={t("Show deleted messages")}
          hint={t("They stay in chat, struck through, instead of vanishing")}
        />
      </Card>
    ),
    stage: <ChatStage />,
  },
  {
    id: "emotes",
    label: "Emotes",
    eyebrow: "Emotes",
    title: ["Combos, flying emotes and ", "typing", ""],
    get text() {
      return t("When chat spams an emote it can count and float. And the message box can help you find emotes.");
    },
    controls: (
      <Card>
        <Toggle
          setting="comboCounter"
          label={t("Combo counter")}
          hint={t("Shows ×N at the top when 3 or more people send the same emote")}
        />
        <Toggle setting="flyingEmotes" label={t("Flying emotes")} hint={t("Copies of a combo's emote float up over the chat")} />
        <StepperSetting
          setting="flyingEmotesThreshold"
          label={t("People needed")}
          hint={t("Different people before the emote starts flying")}
          min={2}
          max={10}
        />
        <Toggle setting="quickEmotes" label={t("Quick emote bar")} hint={t("Your favourite and most used emotes above the message box")} />
        <ChoiceSetting
          setting="emoteSuggestions"
          label={t("Emote suggestions")}
          hint={t("Tab completes the word at the cursor in every mode")}
          options={[
            {
              value: "typing",
              get label() {
                return t("While typing");
              },
            },
            {
              value: "colon",
              get label() {
                return t("After :");
              },
            },
            { value: "off", label: "Off" },
          ]}
        />
        <Toggle setting="smoothCaret" label={t("Smooth caret")} hint={t("A caret that glides as you type")} />
        <Toggle setting="typingSound" label={t("Typing sound")} hint={t("A soft key sound for each letter")} />
      </Card>
    ),
    stage: <ChatStage composer />,
  },
  {
    id: "events",
    label: "Events",
    get eyebrow() {
      return t("Chat events");
    },
    title: ["Subs, gifts and raids, ", "your", " way"],
    get text() {
      return t("How the stream's big moments look in chat. Pick a style and it plays again, so you see it work.");
    },
    controls: (
      <Card>
        <ChoiceSetting
          setting="eventStyle"
          label={t("Event style")}
          hint={t("Volume: a box as loud as the event is big. Marker: no boxes, bigger type with a highlighter. Minimal: plain lines.")}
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
        <Toggle setting="kicksInChat" label={t("Kicks gifts in chat")} hint={t("A card for each gift of Kicks")} />
      </Card>
    ),
    stage: <EventsStage />,
  },
  {
    id: "people",
    label: "People",
    get eyebrow() {
      return t("Friends and highlights");
    },
    title: ["Notice the ", "people", " you care about"],
    get text() {
      return t("Add chatters as friends, highlight words and get a sound when someone mentions you.");
    },
    controls: (
      <Card>
        <ChoiceSetting
          setting="friendStyle"
          label={t("How friends look")}
          hint={t("Click a name in chat, then the star, to add a friend")}
          options={[
            { value: "badge", label: "Badge" },
            { value: "highlight", label: "Highlight" },
            { value: "both", label: "Both" },
            { value: "stars", label: "★ Stars" },
          ]}
        />
        <Toggle setting="mentionHighlight" label={t("Highlight mentions")} hint={t("Messages that name you get a green mark")} />
        <Toggle setting="mentionSound" label={t("Mention sound")} />
        <HighlightWordsSetting />
      </Card>
    ),
    stage: <PeopleStage />,
  },
  {
    id: "notifications",
    label: "Alerts",
    eyebrow: "Notifications",
    title: ["Never miss a ", "stream", ""],
    get text() {
      return t("Get an alert when a channel you follow goes live, even while SideKick sits in the tray.");
    },
    controls: (
      <Card>
        <Toggle setting="liveNotifications" label={t("Notify me when a channel I follow goes live")} />
        <ChoiceSetting
          setting="liveNotificationsFor"
          label={t("Notify me about")}
          hint={t("Favorites are the channels you starred")}
          options={[
            {
              value: "all",
              get label() {
                return t("All followed");
              },
            },
            {
              value: "favorites",
              get label() {
                return t("Favorites only");
              },
            },
          ]}
        />
        <ChoiceSetting
          setting="notificationSound"
          label={t("Sound")}
          options={[
            { value: "default", label: "Default" },
            { value: "im", label: "Message" },
            { value: "mail", label: "Mail" },
            { value: "reminder", label: "Reminder" },
            { value: "sms", label: "SMS" },
            { value: "off", label: "Off" },
          ]}
        />
        <Button size="sm" className="self-start" onClick={() => sendTestNotification()}>
          {t("Send a test alert")}
        </Button>
      </Card>
    ),
    stage: <NotifyStage />,
  },
  {
    id: "gems",
    get label() {
      return t("Good to know");
    },
    get eyebrow() {
      return t("Good to know");
    },
    title: ["Things you can ", "do", " here"],
    get text() {
      return t("These work out of the box. A few last switches first.");
    },
    controls: (
      <Card>
        <Toggle setting="audioOn" label={t("Sound enhancer")} hint={t("Keeps loud sounds from being too loud and quiet ones too quiet")} />
        <Toggle setting="miniPlayer" label={t("Mini player")} hint={t("When you leave a stream it keeps playing in a small window")} />
        <ChoiceSetting
          setting="closeAction"
          label={t("When the window is closed")}
          hint={t("Hidden in the tray nothing plays, and go-live alerts still reach you")}
          options={[
            { value: "ask", label: "Ask me" },
            {
              value: "tray",
              get label() {
                return t("Hide to tray");
              },
            },
            { value: "quit", label: "Quit" },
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
      </Card>
    ),
    stage: <GemsStage />,
  },
  {
    id: "accounts",
    get label() {
      return t("Accounts");
    },
    get eyebrow() {
      return t("Kick and Twitch");
    },
    title: ["Everyone you follow, in ", "one", " place"],
    get text() {
      return t(
        "Sign in to Kick, Twitch or both: your follows come along and you can write in chat. Twitch is new in SideKick and does not do everything it does on Kick yet. You can sign in any time later from your account menu.",
      );
    },
    controls: <PlatformAccounts />,
    stage: <AccountsStage />,
  },
  {
    id: "done",
    label: "Done",
    get eyebrow() {
      return t("All set");
    },
    title: ["You are ", "ready", ""],
    get text() {
      return t(
        "Your choices are saved. This was only a taste: Settings holds many more options for the player, chat, moderation, shortcuts and more. You can run this tour again from Settings, About.",
      );
    },
    stage: <DoneStage />,
    center: true,
  },
];

/** First run: a tour of what can be set up, with a live picture of each choice. Shown once; Settings → About brings it back. */
export function OnboardingDialog() {
  const open = useOnboarding((s) => s.open);
  useEffect(() => void checkOnboarding(), []);
  return open ? <Tour /> : null;
}

function Tour() {
  const [index, setIndex] = useState(0);
  const [role, setRole] = useState<Role | null>(null);
  // "Become a partner" closes the tour first, then opens the partner wizard.
  const wantsPartner = useRef(false);
  const steps = useMemo(() => {
    const extra: Record<string, Step> = {
      role: roleStep(role, setRole),
      theme: THEME_STEP,
      sidechat: SIDECHAT_STEP,
      partner: partnerStep(wantsPartner),
    };
    const byId = new Map(STEPS.map((step) => [step.id, step]));
    return onboardingStepIds(role).map((id) => extra[id] ?? (byId.get(id) as Step));
  }, [role]);
  const close = useCallback(() => {
    closeOnboarding();
    if (wantsPartner.current) openPartnerWizard("onboarding");
  }, []);
  return (
    <WizardShell
      steps={steps}
      index={clampIndex(index, steps.length)}
      onIndex={setIndex}
      onClose={close}
      label={t("Set up SideKick")}
      doneLabel={t("Start watching")}
    />
  );
}

/** Right after the welcome: viewer or streamer. Streamers get two more steps before the end. */
function roleStep(role: Role | null, setRole: (role: Role) => void): Step {
  return {
    id: "role",
    get label() {
      return t("You");
    },
    get eyebrow() {
      return t("Who are you");
    },
    title: ["Watching, or ", "streaming", "?"],
    get text() {
      return t("Streamers get a few more steps at the end: their own chat window, and how to become a SideKick Partner.");
    },
    canNext: role !== null,
    controls: <RolePicker role={role} onPick={setRole} />,
    stage: <RoleStage role={role} />,
  };
}

function RolePicker({ role, onPick }: { role: Role | null; onPick(role: Role): void }) {
  const { next } = useWizard();
  const cards = [
    { id: "viewer" as const, icon: MonitorPlay, title: t("I watch"), text: t("Streams, chat and alerts, the way you like them") },
    { id: "streamer" as const, icon: Radio, title: t("I stream"), text: t("All of that, plus tools for your own channel") },
  ];
  return (
    <div role="radiogroup" aria-label={t("Who are you")} className="grid grid-cols-2 gap-3">
      {cards.map(({ id, icon: Icon, title, text }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={role === id}
          onClick={() => {
            onPick(id);
            // Picked: on to the next step, once the choice has lit up.
            setTimeout(next, 260);
          }}
          className={cn(
            "flex flex-col items-start gap-2 rounded-xl border p-4 text-left transition-[border-color,background-color,transform] duration-200 ease-out-quick active:scale-[0.98]",
            role === id ? "border-signal-line bg-signal-soft" : "border-seam bg-raised/50 hover:border-signal-line hover:bg-raised",
          )}
        >
          <span
            className={cn(
              "grid size-9 place-items-center rounded-lg transition-colors",
              role === id ? "bg-signal text-ink" : "bg-signal-soft text-signal",
            )}
          >
            <Icon className="size-5" />
          </span>
          <span className="text-sm font-semibold text-paper">{title}</span>
          <span className="text-2xs leading-snug text-fog">{text}</span>
        </button>
      ))}
    </div>
  );
}

const SIDECHAT_STEP: Step = {
  id: "sidechat",
  label: "SideChat",
  get eyebrow() {
    return t("For streamers");
  },
  title: ["Your chat in a window of ", "its own", ""],
  get text() {
    return t(
      "SideChat is like Chatterino, only better and made for Kick: your channel's chat in a small window that can stay on top of your game or OBS. You find it any time in your account menu, under SideChat.",
    );
  },
  controls: (
    <Card>
      <div className="flex items-center justify-between gap-4 text-[0.8125rem] text-mist">
        {t("Sign in to Kick first, then open it to try.")}
        <Button size="sm" onClick={openSideChat}>
          {t("Open SideChat")}
        </Button>
      </div>
    </Card>
  ),
  stage: <SideChatStage />,
};

function partnerStep(wantsPartner: { current: boolean }): Step {
  return {
    id: "partner",
    get label() {
      return t("Partner");
    },
    get eyebrow() {
      return t("SideKick Partner");
    },
    title: ["", "Grow", " with SideKick"],
    get text() {
      return t(
        "Streamers who support SideKick become SideKick Partners: a badge on their stream, a spot at the top of Home for everyone who uses SideKick, and the song they listen to under their stream. More benefits will come over time.",
      );
    },
    controls: <BecomePartner wantsPartner={wantsPartner} />,
    stage: <BenefitsStage />,
  };
}

function BecomePartner({ wantsPartner }: { wantsPartner: { current: boolean } }) {
  const { finish } = useWizard();
  return (
    <Card>
      <div className="flex items-center justify-between gap-4 text-[0.8125rem] text-mist">
        {t("It takes a minute. The tour ends and the partner wizard opens.")}
        <Button
          size="sm"
          variant="primary"
          onClick={() => {
            wantsPartner.current = true;
            finish();
          }}
        >
          {t("Become a partner")}
        </Button>
      </div>
    </Card>
  );
}

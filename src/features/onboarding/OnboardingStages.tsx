import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import confetti from "canvas-confetti";
import {
  Bell,
  BellOff,
  CalendarClock,
  ClipboardList,
  Clapperboard,
  Gamepad2,
  Gift,
  LayoutGrid,
  Headphones,
  Highlighter,
  MessageSquareText,
  MonitorPlay,
  Play,
  Rewind,
  Search,
  Star,
  UserPlus,
  Volume2,
  VolumeX,
} from "lucide-react";
import { RotateCcw } from "@/components/animate-ui/icons/rotate-ccw";
import { Button } from "@/components/Button";
import { SideKickLogo } from "@/components/SideKickLogo";
import { Avatar } from "@/components/Avatar";
import { KickMark, PlatformMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import type { Platform } from "@/lib/channelKey";
import { cn } from "@/lib/cn";
import type { Emote } from "@/kick/emotes";
import type { ChatMessage } from "@/kick/types";
import { useSession } from "@/features/auth/session";
import { ChatMessageRow, type RowHighlights } from "@/features/chat/ChatMessageRow";
import { ComboPill } from "@/features/chat/ChatList";
import { KicksRow } from "@/features/chat/KicksRow";
import { RaidRow } from "@/features/chat/RaidRow";
import { SubRow } from "@/features/chat/SubRow";
import { GREEN } from "@/features/chat/events/eventEffects";
import { useSettings } from "@/features/settings/settings";
import { demoEvents, peopleLines, script, useDemoEmotes } from "./demo";
import { t } from "@/i18n";

/** The right half of each step: a picture of what the settings on the left do, drawn by the app's own components where it can. */

const rise = (i: number): CSSProperties => ({ animationDelay: `${120 + i * 70}ms` });
const RISE = "motion-safe:animate-[rise-in_460ms_var(--ease-out-quick)_both]";

// ───────────────────────── Welcome ─────────────────────────

const FEATURES: Array<{ icon: typeof Bell; title: string; text: string }> = [
  {
    icon: MonitorPlay,
    get title() {
      return t("Its own player");
    },
    get text() {
      return t("Low latency, ambient glow, sound enhancer");
    },
  },
  { icon: MessageSquareText, title: "A better chat", text: "7TV emotes, combos, event cards" },
  {
    icon: Bell,
    get title() {
      return t("Live alerts");
    },
    get text() {
      return t("Know the moment a followed channel starts");
    },
  },
  {
    icon: Clapperboard,
    title: "Clips",
    get text() {
      return t("Cut one while you watch");
    },
  },
  {
    icon: Rewind,
    get title() {
      return t("Live rewind");
    },
    get text() {
      return t("Go back in a live stream and return");
    },
  },
  {
    icon: LayoutGrid,
    get title() {
      return t("Kick and Twitch");
    },
    get text() {
      return t("Follow and watch both in one place");
    },
  },
];

export function WelcomeStage() {
  return (
    <div className="flex w-full flex-col items-center gap-6">
      <div className={cn("relative flex h-16 items-center justify-center", RISE)} style={rise(0)}>
        <span
          aria-hidden
          className="absolute h-24 w-64 rounded-full bg-signal/20 blur-3xl motion-safe:animate-[glow-breathe_3.4s_ease-in-out_infinite]"
        />
        <SideKickLogo height={34} className="relative text-paper" />
      </div>
      <ul className="grid w-full grid-cols-2 gap-2.5">
        {FEATURES.map(({ icon: Icon, title, text }, i) => (
          <li
            key={title}
            className={cn(
              "flex flex-col gap-1 rounded-xl border border-seam bg-raised/60 p-3 transition-colors duration-200 hover:border-signal-line hover:bg-raised",
              RISE,
            )}
            style={rise(i + 1)}
          >
            <span className="flex size-7 items-center justify-center rounded-lg bg-signal-soft text-signal">
              <Icon className="size-4" />
            </span>
            <span className="mt-1 text-[0.8125rem] font-medium text-paper">{t(title)}</span>
            <span className="text-2xs leading-snug text-fog">{t(text)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────── Player ─────────────────────────

export function PlayerStage() {
  const autoplay = useSettings((s) => s.autoplay);
  const lowLatency = useSettings((s) => s.lowLatency);
  const ambient = useSettings((s) => s.ambient);
  const showLatency = useSettings((s) => s.showLatency);
  const reducer = useSettings((s) => s.latencyReducer);
  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!autoplay) return;
    const id = setInterval(() => setClock((c) => c + 1), 1000);
    return () => clearInterval(id);
  }, [autoplay]);
  // Low latency alone keeps a few seconds; the catch-up speeds playback up a little whenever it drifts, down to well under one.
  const latency = lowLatency ? (reducer ? 0.68 : 3.8) : reducer ? 8.1 : 14.2;
  return (
    <div className="flex w-full flex-col gap-3">
      <div className="relative">
        <div
          aria-hidden
          className={cn(
            "absolute -inset-3 rounded-[28px] bg-[conic-gradient(from_200deg,#53fc18,#1d8a5b,#3b82f6,#53fc18)] blur-2xl transition-opacity duration-700",
            ambient ? "opacity-45" : "opacity-0",
          )}
        />
        <div className="relative aspect-video overflow-hidden rounded-xl border border-seam-strong bg-ink shadow-[var(--shadow-pop)]">
          <div className="absolute inset-0 overflow-hidden bg-[radial-gradient(120%_120%_at_20%_0%,#17402a,#0a0c0b_62%)]">
            <div
              aria-hidden
              className="absolute -top-1/4 -left-1/4 size-3/4 rounded-full bg-signal/25 blur-3xl motion-safe:animate-[wiz-drift_9s_ease-in-out_infinite]"
            />
            <div
              aria-hidden
              className="absolute -right-1/4 -bottom-1/3 size-3/4 rounded-full bg-sky-500/20 blur-3xl motion-safe:animate-[wiz-drift_11s_ease-in-out_infinite_reverse]"
            />
          </div>
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
            <span className="flex items-center gap-1 rounded-md bg-alert px-1.5 py-0.5 text-[0.625rem] font-bold tracking-wide text-white uppercase">
              {t("Live")}
            </span>
            <span className="rounded-md bg-black/55 px-1.5 py-0.5 font-mono text-[0.625rem] text-mist tabular-nums">
              {t("1.2K watching")}
            </span>
          </div>
          {!autoplay && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/35 motion-safe:animate-[fade-in_200ms_ease-out]">
              <span className="flex size-12 items-center justify-center rounded-full bg-signal text-signal-ink shadow-[var(--shadow-glow)]">
                <Play className="size-5 fill-current" />
              </span>
            </div>
          )}
          <div className="absolute inset-x-0 bottom-0 flex items-center gap-2.5 bg-gradient-to-t from-black/75 to-transparent px-3 pt-6 pb-2">
            {autoplay ? (
              <span className="flex h-3 items-end gap-0.5" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <i
                    key={i}
                    className="h-full w-0.5 origin-bottom rounded-full bg-signal motion-safe:animate-[wiz-eq_900ms_ease-in-out_infinite]"
                    style={{ animationDelay: `${i * 160}ms` }}
                  />
                ))}
              </span>
            ) : (
              <Play className="size-3 fill-current text-mist" />
            )}
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/15">
              <span
                className="block h-full rounded-full bg-signal transition-[width] duration-1000 ease-linear"
                style={{ width: autoplay ? `${Math.min(100, 38 + (clock % 60))}%` : "38%" }}
              />
            </span>
            <span className="font-mono text-[0.625rem] text-mist tabular-nums">{t("LIVE")}</span>
          </div>
        </div>
      </div>
      <div className="flex min-h-7 items-center justify-between gap-3 text-2xs">
        <span
          className={cn(
            "flex items-center gap-1.5 rounded-md bg-raised px-2 py-1 font-mono text-mist ring-1 ring-seam transition-opacity duration-300",
            !showLatency && "opacity-0",
          )}
        >
          <span className={cn("size-1.5 rounded-full", lowLatency ? "bg-signal" : "bg-amber")} />
          {t("Latency")} {latency.toFixed(latency < 1 ? 2 : 1)} s
        </span>
        <span className="text-fog">
          {lowLatency
            ? reducer
              ? t("Right on the streamer's heels")
              : t("A few seconds behind the streamer")
            : reducer
              ? t("Catching up a little faster")
              : t("Smoother, further behind")}
        </span>
      </div>
    </div>
  );
}

// ───────────────────────── Chat ─────────────────────────

const CHAT_FONT = { small: "0.75rem", medium: "0.8125rem", large: "0.9375rem" } as const;
const HIGHLIGHTS: RowHighlights = { mentionName: null, words: [], friends: [], friendInfo: {}, friendStyle: "badge" };
/** A combo builds up, holds, ends, and starts over. */
const SEQ = [null, null, 3, 4, 5, 6, 7, 8, 9, 9, 9, null];

/** A panel of chat that keeps talking. `children` is drawn over it. */
function ChatPanel({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div className={cn("relative h-[340px] w-full overflow-hidden rounded-xl border border-seam bg-ink [container-type:size]", className)}>
      {children}
    </div>
  );
}

/** Chat as the viewer set it up, talking among itself: 7TV's real emotes, combos, flying emotes and the quick emote bar. */
export function ChatStage({ composer = false }: { composer?: boolean }) {
  const timestamps = useSettings((s) => s.chatTimestamps);
  const fontSize = useSettings((s) => s.chatFontSize);
  const emotesOn = useSettings((s) => s.emotes7tv);
  const comboOn = useSettings((s) => s.comboCounter);
  const flyOn = useSettings((s) => s.flyingEmotes);
  const quickBar = useSettings((s) => s.quickEmotes);
  const { words, emotes } = useDemoEmotes(emotesOn);
  const lead = emotes[0] as Emote;

  // What chat says is made from whichever emotes are current when its turn comes.
  const latest = useRef(emotes);
  latest.current = emotes;
  const next = useRef(0);
  const [lines, setLines] = useState<ChatMessage[]>(() =>
    script(emotes)
      .slice(2, 5)
      .map((make, i) => make(i)),
  );
  useEffect(() => {
    const id = setInterval(() => {
      const lines = script(latest.current);
      const make = lines[next.current % lines.length] as (who: number) => ChatMessage;
      setLines((all) => [...all.slice(-7), make(next.current % 5)]);
      next.current += 1;
    }, 2200);
    return () => clearInterval(id);
  }, []);

  const [beat, setBeat] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setBeat((b) => (b + 1) % SEQ.length), 650);
    return () => clearInterval(id);
  }, []);
  const count = SEQ[beat];

  const [flyers, setFlyers] = useState<Array<{ id: number; left: number; size: number; ms: number }>>([]);
  const flyId = useRef(0);
  useEffect(() => {
    if (!flyOn) {
      setFlyers([]);
      return;
    }
    const id = setInterval(() => {
      flyId.current += 1;
      setFlyers((all) => [
        ...all.slice(-6),
        { id: flyId.current, left: 8 + Math.random() * 78, size: 22 + Math.random() * 14, ms: 2600 + Math.random() * 1600 },
      ]);
    }, 750);
    return () => clearInterval(id);
  }, [flyOn]);

  return (
    <div className="flex w-full flex-col gap-2">
      <ChatPanel className={composer ? "h-[290px]" : undefined}>
        <div className="absolute inset-0" style={{ fontSize: CHAT_FONT[fontSize], lineHeight: 1.5 }}>
          <div className="flex h-full flex-col justify-end overflow-hidden pt-8 pb-2 [mask-image:linear-gradient(to_bottom,transparent,black_44px)]">
            {lines.map((message) => (
              <ChatMessageRow key={message.id} message={message} showTimestamp={timestamps} words={words} highlights={HIGHLIGHTS} />
            ))}
          </div>
        </div>
        {flyOn && (
          <div aria-hidden className="pointer-events-none absolute inset-0 z-[5] overflow-hidden">
            {flyers.map((f) => (
              <img
                key={f.id}
                src={lead.url}
                alt=""
                onAnimationEnd={() => setFlyers((all) => all.filter((x) => x.id !== f.id))}
                className="absolute bottom-0 w-auto opacity-0 [animation-fill-mode:forwards]"
                style={{ left: `${f.left}%`, height: f.size, animation: `fly-up ${f.ms}ms ease-out forwards` }}
              />
            ))}
          </div>
        )}
        {comboOn && typeof count === "number" && <ComboPill combo={{ emote: lead, count }} />}
      </ChatPanel>
      {composer && (
        <div className="flex flex-col gap-1.5 rounded-xl border border-seam bg-ink p-2">
          {quickBar && (
            <div className="flex items-center gap-1 motion-safe:animate-[fade-in_200ms_ease-out]">
              {emotes.map((e) => (
                <span key={e.name} className="flex size-7 items-center justify-center rounded-md bg-raised">
                  <img src={e.url} alt={e.name} className="h-5 w-auto" />
                </span>
              ))}
              <span className="ml-1 text-2xs text-fog">{t("Quick emotes")}</span>
            </div>
          )}
          <div className="flex h-8 items-center rounded-lg border border-seam bg-graphite px-3 text-xs text-fog">{t("Send a message")}</div>
        </div>
      )}
    </div>
  );
}

// ───────────────────────── Friends and highlights ─────────────────────────

/** Chat with a friend, a mention of you and a highlighted word, drawn the way the viewer's settings say. */
export function PeopleStage() {
  const friendStyle = useSettings((s) => s.friendStyle);
  const mentions = useSettings((s) => s.mentionHighlight);
  const words = useSettings((s) => s.highlightWords);
  const fontSize = useSettings((s) => s.chatFontSize);
  const timestamps = useSettings((s) => s.chatTimestamps);
  const me = useSession((s) => s.user?.name) ?? "you";
  const word = words[0] ?? "clutch";
  const lines = useMemo(() => peopleLines(me, word), [me, word]);
  const highlights = useMemo<RowHighlights>(
    () => ({
      mentionName: mentions ? me : null,
      words: [word],
      friends: ["nova_k"],
      friendInfo: { nova_k: { nickname: "", note: "" } },
      friendStyle,
    }),
    [mentions, me, word, friendStyle],
  );
  return (
    <div className="flex w-full flex-col gap-3">
      <ChatPanel className="h-[250px]">
        <div className="absolute inset-0" style={{ fontSize: CHAT_FONT[fontSize], lineHeight: 1.5 }}>
          <div className="flex h-full flex-col justify-end overflow-hidden pt-6 pb-2">
            {lines.map((message) => (
              <ChatMessageRow key={message.id} message={message} showTimestamp={timestamps} words={NO_WORDS} highlights={highlights} />
            ))}
          </div>
        </div>
      </ChatPanel>
      <ul className="grid grid-cols-2 gap-2">
        {TOOLS.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-2.5 rounded-xl border border-seam bg-raised/60 p-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-signal-soft text-signal">
              <Icon className="size-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-xs font-medium text-paper">{t(title)}</span>
              <span className="block text-2xs leading-snug text-fog">{t(text)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const NO_WORDS: ReadonlyMap<string, Emote> = new Map();

const TOOLS: Array<{ icon: typeof Bell; title: string; text: string }> = [
  {
    icon: UserPlus,
    title: "Friends",
    get text() {
      return t("Click a name, then the star, to add a friend");
    },
  },
  {
    icon: Highlighter,
    get title() {
      return t("Highlight words");
    },
    get text() {
      return t("Words you add get an amber mark");
    },
  },
  {
    icon: ClipboardList,
    title: "Copypastas",
    get text() {
      return t("Pin them above the message box");
    },
  },
  {
    icon: CalendarClock,
    get title() {
      return t("Scheduled messages");
    },
    get text() {
      return t("Send one on a timer, like every hour");
    },
  },
  {
    icon: VolumeX,
    get title() {
      return t("Mute a user");
    },
    get text() {
      return t("Hidden everywhere, on your account only");
    },
  },
  {
    icon: Gift,
    title: "Kicks",
    get text() {
      return t("Send gifts of Kicks without leaving the stream");
    },
  },
];

// ───────────────────────── Chat events ─────────────────────────

const GAP_MS = 1100;

/** The rows of one kind of notice, in the style the viewer picked; the same choice the real chat makes. */
const EventLine = memo(function EventLine({ message, timestamps }: { message: ChatMessage; timestamps: boolean }) {
  if (message.kicks) return <KicksRow message={message} showTimestamp={timestamps} words={NO_WORDS} />;
  if (message.raid) return <RaidRow message={message} showTimestamp={timestamps} />;
  if (message.sub) return <SubRow message={message} showTimestamp={timestamps} words={NO_WORDS} />;
  return null;
});

export function EventsStage() {
  const style = useSettings((s) => s.eventStyle);
  const confettiOn = useSettings((s) => s.eventConfetti);
  const kicksOn = useSettings((s) => s.kicksInChat);
  const timestamps = useSettings((s) => s.chatTimestamps);
  const [run, setRun] = useState(0);
  const [shown, setShown] = useState<ChatMessage[]>([]);

  // Each run plays the notices one after another, new each time, so they celebrate as fresh ones do.
  useEffect(() => {
    setShown([]);
    const timers = demoEvents().map((event, i) =>
      setTimeout(() => setShown((all) => [...all, { ...event, createdAt: Date.now() }]), 250 + i * GAP_MS),
    );
    return () => timers.forEach(clearTimeout);
  }, [run]);

  // Changing the look plays it again, so the change is seen on the real thing.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setRun((r) => r + 1);
  }, [style, confettiOn]);

  return (
    <div className="flex w-full flex-col gap-2.5">
      <ChatPanel className="h-[380px]">
        <div
          className="absolute inset-0 flex flex-col justify-end overflow-hidden pt-8 pb-2 [mask-image:linear-gradient(to_bottom,transparent,black_36px)]"
          style={{ fontSize: CHAT_FONT.medium, lineHeight: 1.5 }}
        >
          {shown.map((message) =>
            kicksOn || !message.kicks ? <EventLine key={`${run}-${message.id}`} message={message} timestamps={timestamps} /> : null,
          )}
        </div>
      </ChatPanel>
      <Button size="sm" variant="ghost" className="self-end" onClick={() => setRun((r) => r + 1)}>
        <RotateCcw animateOnHover animateOnTap className="size-3.5" />
        {t("Play again")}
      </Button>
    </div>
  );
}

// ───────────────────────── Notifications ─────────────────────────

const SOUND_LABEL = { default: "Default", im: "Message", mail: "Mail", reminder: "Reminder", sms: "SMS", off: "Off" } as const;

export function NotifyStage() {
  const on = useSettings((s) => s.liveNotifications);
  const only = useSettings((s) => s.liveNotificationsFor);
  const sound = useSettings((s) => s.notificationSound);
  // The alert slides in, stays, and leaves, over and over; a tick restarts it.
  const [cycle, setCycle] = useState(0);
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setCycle((c) => c + 1), 5200);
    return () => clearInterval(id);
  }, [on]);
  return (
    <div className="flex w-full flex-col items-center gap-5">
      <div className="relative flex h-[190px] w-full items-center justify-center">
        {on ? (
          <div
            key={cycle}
            className="w-full max-w-[340px] overflow-hidden rounded-xl border border-seam-strong bg-raised shadow-[var(--shadow-pop)] motion-safe:animate-[wiz-toast_5200ms_var(--ease-out-quick)_both]"
          >
            <div className="flex items-center gap-2 px-3 pt-2.5 text-2xs text-fog">
              <SideKickLogo height={8} className="text-fog" />
              <span className="ml-auto">{t("now")}</span>
            </div>
            <div className="flex items-center gap-3 px-3 pt-2 pb-3">
              <span className="relative size-11 shrink-0 rounded-full bg-gradient-to-br from-signal to-emerald-700">
                <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-raised bg-alert" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-[0.8125rem] font-semibold text-paper">
                  {t("nova_k is live")}
                  {only === "favorites" && <Star className="size-3 fill-amber text-amber" />}
                </span>
                <span className="block truncate text-xs text-mist">{t("Ranked grind, then chill with chat")}</span>
                <span className="block text-2xs text-fog">{t("Just Chatting")}</span>
              </span>
            </div>
            <div className="h-16 bg-[radial-gradient(90%_140%_at_30%_0%,#1c4a2e,#101514)]" />
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 text-fog motion-safe:animate-[fade-in_250ms_ease-out]">
            <BellOff className="size-8" />
            <span className="text-xs">{t("Go-live alerts are off")}</span>
          </div>
        )}
      </div>
      <div className="flex items-center gap-2 text-2xs text-fog">
        {on && sound !== "off" ? <Volume2 className="size-3.5 text-signal" /> : <VolumeX className="size-3.5" />}
        <span>
          {t("Sound:")} <span className="text-mist">{SOUND_LABEL[sound]}</span>
          {on && ` · ${only === "all" ? "every channel you follow" : "your favorites"}`}
        </span>
      </div>
    </div>
  );
}

// ───────────────────────── Good to know ─────────────────────────

/** The newest things, shown large at the top. */
const NEW_GEMS: Array<{ icon: typeof Bell; title: string; text: string }> = [
  {
    icon: LayoutGrid,
    title: "Multistream",
    get text() {
      return t("Watch several streams at once, Kick and Twitch mixed");
    },
  },
  {
    icon: Gamepad2,
    get title() {
      return t("Big Picture mode");
    },
    get text() {
      return t("A couch mode for the TV, driven by keyboard or controller");
    },
  },
];

/** The rest, as short lines. (Mini player and the sound enhancer are the switches beside this, so they are not repeated here.) */
const GEMS: Array<{ icon: typeof Bell; title: string; text: string }> = [
  {
    icon: Rewind,
    get title() {
      return t("Live rewind");
    },
    get text() {
      return t("Drag back on the timeline of a live stream, then jump to live");
    },
  },
  {
    icon: Clapperboard,
    title: "Clips",
    get text() {
      return t("Cut a clip while you watch, no website needed");
    },
  },
  {
    icon: Search,
    title: "Search",
    get text() {
      return t("Press Ctrl+K to find any Kick or Twitch channel");
    },
  },
  {
    icon: Headphones,
    get title() {
      return t("Audio only");
    },
    get text() {
      return t("Listen with almost no bandwidth");
    },
  },
  {
    icon: Star,
    title: "Favorites",
    get text() {
      return t("Star channels to pin them first and alert for just them");
    },
  },
  {
    icon: Bell,
    get title() {
      return t("Synced follows");
    },
    get text() {
      return t("Sign in and your Kick and Twitch follows come along");
    },
  },
];

export function GemsStage() {
  return (
    <div className="flex w-full flex-col gap-3">
      <ul className="grid grid-cols-2 gap-2.5">
        {NEW_GEMS.map(({ icon: Icon, title, text }, i) => (
          <li
            key={title}
            className={cn(
              "relative flex flex-col gap-1.5 overflow-hidden rounded-xl border border-signal-line bg-gradient-to-br from-signal/[0.12] via-raised/70 to-raised/40 p-3.5 shadow-[0_10px_30px_-18px_var(--color-signal)]",
              RISE,
            )}
            style={rise(i)}
          >
            <span className="flex items-center justify-between">
              <span className="flex size-8 items-center justify-center rounded-lg bg-signal text-signal-ink">
                <Icon className="size-4" />
              </span>
              <span className="rounded-full bg-signal/15 px-2 py-0.5 text-[0.625rem] font-bold tracking-[0.08em] text-signal uppercase">
                {t("New")}
              </span>
            </span>
            <span className="mt-0.5 text-[0.8125rem] font-semibold text-paper">{t(title)}</span>
            <span className="text-2xs leading-snug text-mist">{t(text)}</span>
          </li>
        ))}
      </ul>
      <ul className="flex flex-col divide-y divide-seam overflow-hidden rounded-xl border border-seam bg-raised/50">
        {GEMS.map(({ icon: Icon, title, text }, i) => (
          <li
            key={title}
            className={cn("flex items-center gap-3 px-3 py-2.5 transition-colors duration-150 hover:bg-raised", RISE)}
            style={rise(i + NEW_GEMS.length)}
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-signal-soft text-signal">
              <Icon className="size-[15px]" />
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="text-[0.8125rem] font-medium text-paper">{t(title)}</span>
              <span className="mt-0.5 text-2xs leading-snug text-fog">{t(text)}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────── Accounts ─────────────────────────

/** Made-up channels for the picture: the rail with Kick and Twitch side by side. */
const RAIL: Array<{ name: string; platform: Platform; viewers: string; game: string }> = [
  { name: "nightowl", platform: "kick", viewers: "12,4K", game: "Just Chatting" },
  { name: "pixelqueen", platform: "twitch", viewers: "8,1K", game: "Grand Theft Auto VI" },
  { name: "speedrunbro", platform: "twitch", viewers: "2,3K", game: "Minecraft" },
  { name: "chillvibes", platform: "kick", viewers: "940", game: "Music" },
];

export function AccountsStage() {
  return (
    <div className="flex w-full flex-col items-center gap-5">
      <div className={cn("flex items-center gap-4", RISE)} style={rise(0)}>
        <span className="flex size-14 items-center justify-center rounded-2xl bg-[#53FC18] shadow-[0_8px_30px_-8px_rgb(83_252_24/0.8)] ring-1 ring-white/10">
          <KickMark className="h-6 w-auto fill-black" />
        </span>
        <span aria-hidden className="text-2xl font-light text-fog">
          +
        </span>
        <span className="flex size-14 items-center justify-center rounded-2xl bg-[#9146FF] shadow-[0_8px_30px_-8px_rgb(145_70_255/0.8)] ring-1 ring-white/10">
          <SocialIcon platform="twitch" className="size-7 text-white" />
        </span>
      </div>
      <ul className="flex w-full flex-col gap-1.5 rounded-xl border border-seam bg-raised/60 p-2">
        {RAIL.map((channel, i) => (
          <li key={channel.name} className={cn("flex items-center gap-3 rounded-lg px-2 py-1.5", RISE)} style={rise(i + 1)}>
            <span className="relative shrink-0">
              <Avatar src={null} name={channel.name} size={32} live />
              <PlatformMark platform={channel.platform} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-[0.8125rem] font-semibold text-paper">{channel.name}</span>
              <span className="truncate text-2xs text-fog">{channel.game}</span>
            </span>
            <span className="flex items-center gap-1.5 text-xs text-mist tabular">
              <span className="size-1.5 rounded-full bg-signal" />
              {channel.viewers}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ───────────────────────── Done ─────────────────────────

export function DoneStage() {
  const mark = useRef<HTMLSpanElement>(null);
  // Thrown from the tick itself, once the dialog and the picture have settled in place.
  useEffect(() => {
    const timer = setTimeout(() => {
      const rect = mark.current?.getBoundingClientRect();
      if (!rect) return;
      const origin = { x: (rect.left + rect.width / 2) / window.innerWidth, y: (rect.top + rect.height / 2) / window.innerHeight };
      const shared = { colors: GREEN, zIndex: 150, useWorker: false, disableForReducedMotion: true, origin } as const;
      void confetti({ ...shared, particleCount: 90, spread: 80, startVelocity: 48, angle: 90 });
      void confetti({ ...shared, particleCount: 60, spread: 120, startVelocity: 34, angle: 90, shapes: ["star", "circle"] });
    }, 900);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="relative flex size-56 items-center justify-center">
      <span
        aria-hidden
        className="absolute inset-0 rounded-full bg-signal/20 blur-2xl motion-safe:animate-[glow-breathe_3.2s_ease-in-out_infinite]"
      />
      <span
        aria-hidden
        className="absolute inset-4 rounded-full border border-signal-line motion-safe:animate-[wiz-pulse-ring_2.8s_var(--ease-out-quick)_infinite]"
      />
      <span
        ref={mark}
        className="relative flex size-32 items-center justify-center rounded-full bg-signal text-signal-ink shadow-[var(--shadow-glow)] motion-safe:animate-[wiz-ring_620ms_var(--ease-out-quick)_both]"
      >
        <svg
          viewBox="0 0 24 24"
          className="size-16"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          <path
            d="M5 12.5l4.5 4.5L19 7.5"
            strokeDasharray={60}
            className="motion-safe:animate-[wiz-draw_560ms_var(--ease-out-quick)_320ms_both]"
          />
        </svg>
      </span>
    </div>
  );
}

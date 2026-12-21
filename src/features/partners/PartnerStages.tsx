/**
 * The right half of each SideKick Partner wizard step: a small looping picture of what the step is about. Each one runs on an act
 * table (see useActs): elements pick their classes from the act and CSS transitions do the motion. With reduced motion each shows
 * its last act and holds still. Names and faces are made up, except the streamer's own (code, Discord account, song).
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import confetti from "canvas-confetti";
import { Check, Hourglass, MousePointer2, Music2 } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { KickMark } from "@/components/PlatformMark";
import { SideKickLogo } from "@/components/SideKickLogo";
import { SocialIcon } from "@/components/SocialIcon";
import { cn } from "@/lib/cn";
import { GREEN } from "@/features/chat/events/eventEffects";
import { useActs } from "@/features/wizard/useActs";
import type { NowPlaying } from "@/kick/thirdParty/lanyard";
import { t } from "@/i18n";

const EASE = "transition-all duration-500 ease-out-quick";
const DISCORD_BG = "#313338";
const DISCORD_SIDE = "#1e1f22";
const BLURPLE = "#5865f2";

/** A pointer that glides to `at` (percent of the stage). */
function Pointer({ at, pressed }: { at: { left: number; top: number }; pressed?: boolean }) {
  return (
    <MousePointer2
      aria-hidden
      className={cn(
        "absolute z-20 size-5 fill-paper text-ink drop-shadow-[0_2px_4px_rgb(0_0_0/0.5)] transition-[left,top,scale] duration-700 ease-out-quick",
        pressed && "scale-90",
      )}
      style={{ left: `${at.left}%`, top: `${at.top}%` }}
    />
  );
}

/** A 16:10 box everything inside is placed in by percent. */
function Frame({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-seam bg-ink shadow-[var(--shadow-pop)]",
        className,
      )}
      style={style}
    >
      {children}
    </div>
  );
}

/** A made-up stream thumbnail. */
function Thumb({ from, to, className }: { from: string; to: string; className?: string }) {
  return <span className={cn("block rounded-md", className)} style={{ background: `linear-gradient(135deg, ${from}, ${to})` }} />;
}

/** A spinning record with the cover in the middle. */
export function Record({ song, size = 176 }: { song: Pick<NowPlaying, "artUrl"> | null; size?: number }) {
  return (
    <span
      className="relative grid place-items-center rounded-full shadow-[0_18px_60px_rgb(0_0_0/0.55)] motion-safe:animate-[spin_7s_linear_infinite]"
      style={{ width: size, height: size, background: "repeating-radial-gradient(circle, #151515 0 2px, #1d1d1d 2px 3px)" }}
    >
      <span className="absolute inset-[30%] overflow-hidden rounded-full bg-[#1db954]/30">
        {song?.artUrl ? (
          <img src={song.artUrl} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover" />
        ) : (
          <Music2 className="absolute inset-0 m-auto size-1/2 text-[#1db954]" />
        )}
        <span className="absolute inset-[42%] rounded-full bg-ink" />
      </span>
    </span>
  );
}

// ───────────────────────── Benefits: badge, Home spot, music ─────────────────────────

const BENEFIT_ACTS = [
  ["card", 900],
  ["badge", 1300],
  ["home", 1700],
  ["music", 2600],
  ["reset", 500],
] as const;

const OTHERS = [
  { from: "#f5c518", to: "#e5532d" },
  { from: "#2bd2ff", to: "#2b5cff" },
  { from: "#ff5ea8", to: "#9146ff" },
];

export function BenefitsStage() {
  const act = useActs(BENEFIT_ACTS, true, "music");
  const at = BENEFIT_ACTS.findIndex(([a]) => a === act);
  const badge = at >= 1 && act !== "reset";
  const top = at >= 2 && act !== "reset";
  const music = act === "music";
  return (
    <Frame>
      {/* Placed in percent of the box: a card is 28% wide (about 28% of the height); the row's slots start at 5, 36.5 and 68%. */}
      <p className="absolute top-[6%] left-[5%] text-[0.55rem] font-semibold tracking-[0.12em] text-signal uppercase">
        {top ? t("SideKick Partners") : t("Recommended for you")}
      </p>
      <p
        className={cn(
          "absolute top-[49%] left-[5%] text-[0.55rem] font-semibold tracking-[0.12em] text-mist uppercase",
          EASE,
          top ? "opacity-100" : "opacity-0",
        )}
      >
        {t("Recommended for you")}
      </p>
      {OTHERS.map((o, i) => (
        <div key={i} className={cn("absolute w-[28%]", EASE)} style={{ left: `${5 + i * 31.5}%`, top: top ? "59%" : "16%" }}>
          <Thumb from={o.from} to={o.to} className="aspect-video w-full opacity-70" />
          <span className="mt-1 block h-1.5 w-1/2 rounded bg-paper/25" />
        </div>
      ))}
      {/* The partner's card: below the row, it gets its badge, then the partners' own row above the recommendations. */}
      <div
        className={cn("absolute left-[5%] w-[28%]", EASE, act === "reset" ? "scale-95 opacity-0" : "scale-100 opacity-100")}
        style={{ top: top ? "16%" : "56%" }}
      >
        {/* As on Home: the accent border all round, the words in a tab hanging from its top edge (PartnerFrameTab). */}
        <div
          className={cn(
            "relative overflow-hidden rounded-md ring-2 transition-[box-shadow] duration-500",
            badge ? "ring-signal shadow-[0_0_18px_-6px_var(--color-signal)]" : "ring-transparent",
          )}
        >
          <Thumb from="#53fc18" to="#0e7a3a" className="aspect-video w-full rounded-none" />
          <span
            className={cn(
              "absolute top-0 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-b bg-signal px-1.5 pt-px pb-0.5 text-[0.375rem] leading-none font-black tracking-[0.06em] whitespace-nowrap text-ink uppercase transition-transform duration-500 ease-out-quick",
              badge ? "translate-y-0" : "-translate-y-full",
            )}
          >
            {t("SideKick Partner")}
          </span>
        </div>
        <span className="mt-1 block h-1.5 w-2/3 rounded bg-paper/50" />
      </div>
      <div
        className={cn(
          "absolute top-[19%] left-[38%] flex items-center gap-2 rounded-full bg-raised/90 py-1 pr-3 pl-1 ring-1 ring-white/10",
          EASE,
          music ? "translate-y-0 opacity-100" : "translate-y-4 opacity-0",
        )}
      >
        <Record song={null} size={30} />
        <span className="flex flex-col">
          <span className="text-[0.6rem] font-semibold text-paper">Midnight Drive</span>
          <span className="text-[0.55rem] text-mist">Neon Coast</span>
        </span>
        <SocialIcon platform="spotify" className="size-3.5 text-[#1db954]" />
      </div>
    </Frame>
  );
}

// ───────────────────────── Intro / sign in / waiting / approved ─────────────────────────

/**
 * The intro's picture: the SideKick wordmark (in the theme's own lettering) over PARTNER, and a partner's stream card as Home
 * shows it, with the accent border and the tab hanging from its top edge.
 */
export function BadgeStage() {
  return (
    <div className="relative flex w-72 flex-col items-center gap-6">
      <span aria-hidden className="absolute inset-x-0 top-1/3 h-40 rounded-full bg-signal/15 blur-3xl" />
      <span className="relative flex flex-col items-center gap-2 motion-safe:animate-[rise-in_520ms_var(--ease-out-quick)_both]">
        <SideKickLogo height={30} />
        <span className="text-xs font-black tracking-[0.5em] text-signal uppercase">{t("Partner")}</span>
      </span>
      <div className="relative w-full motion-safe:animate-[rise-in_620ms_var(--ease-out-quick)_both]" style={{ animationDelay: "120ms" }}>
        <div className="relative overflow-hidden rounded-xl shadow-[0_0_28px_-8px_var(--color-signal)] ring-2 ring-signal">
          <Thumb from="#53fc18" to="#0e7a3a" className="aspect-video w-full rounded-none" />
          <span className="absolute top-2 left-2 rounded-[4px] bg-signal px-1.5 py-0.5 text-[0.5625rem] font-bold tracking-[0.06em] text-signal-ink">
            {t("LIVE")}
          </span>
          <span className="absolute top-0 left-1/2 flex -translate-x-1/2 items-center rounded-b-md bg-signal px-2.5 pt-[0.2rem] pb-[0.3rem] text-[0.5625rem] leading-none font-black tracking-[0.08em] whitespace-nowrap text-ink uppercase">
            {t("SideKick Partner")}
          </span>
        </div>
        <div className="mt-2.5 flex gap-2.5">
          <span className="size-8 shrink-0 rounded-full" style={{ background: "linear-gradient(135deg,#ff9a3d,#ff3d77)" }} />
          <span className="flex flex-1 flex-col gap-1.5 pt-0.5">
            <span className="h-2 w-4/5 rounded bg-paper/40" />
            <span className="h-2 w-2/5 rounded bg-paper/20" />
          </span>
        </div>
      </div>
    </div>
  );
}

export function SignInStage() {
  return (
    <div className="relative flex size-60 items-center justify-center">
      <span
        aria-hidden
        className="absolute inset-0 rounded-full bg-signal/15 blur-2xl motion-safe:animate-[glow-breathe_3.2s_ease-in-out_infinite]"
      />
      <span className="relative flex size-28 items-center justify-center rounded-3xl bg-raised ring-1 ring-signal-line motion-safe:animate-[wiz-ring_620ms_var(--ease-out-quick)_both]">
        <KickMark className="h-10 w-auto text-signal" />
      </span>
    </div>
  );
}

export function WaitingStage() {
  return (
    <div className="relative flex size-60 items-center justify-center">
      <span
        aria-hidden
        className="absolute inset-4 rounded-full border border-amber/40 motion-safe:animate-[wiz-pulse-ring_2.8s_var(--ease-out-quick)_infinite]"
      />
      <span className="relative flex size-28 items-center justify-center rounded-full bg-amber/15 text-amber">
        <Hourglass className="size-12 motion-safe:animate-[spin_6s_steps(2)_infinite]" />
      </span>
    </div>
  );
}

/** The approval: the badge, and confetti thrown from it. */
export function ApprovedStage() {
  const mark = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const rect = mark.current?.getBoundingClientRect();
      if (!rect) return;
      const origin = { x: (rect.left + rect.width / 2) / window.innerWidth, y: (rect.top + rect.height / 2) / window.innerHeight };
      const shared = { colors: GREEN, zIndex: 150, useWorker: false, disableForReducedMotion: true, origin } as const;
      void confetti({ ...shared, particleCount: 110, spread: 90, startVelocity: 50, angle: 90 });
      void confetti({ ...shared, particleCount: 60, spread: 130, startVelocity: 34, angle: 90, shapes: ["star", "circle"] });
    }, 700);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div ref={mark}>
      <BadgeStage />
    </div>
  );
}

// ───────────────────────── Discord: ID, Lanyard, code ─────────────────────────

const SIGN_IN_ACTS = [
  ["rest", 900],
  ["hover", 1000],
  ["click", 450],
  ["done", 2200],
  ["reset", 400],
] as const;

/**
 * Sign in with Discord: Discord's authorize screen for SideKick, the pointer clicks Authorize, and it is connected. Everything is
 * placed in percent of the stage, so the pointer lands on the button at any size.
 */
export function DiscordSignInStage() {
  const act = useActs(SIGN_IN_ACTS, true, "done");
  const done = act === "done";
  const pressed = act === "click";
  // The pointer's tip is its top left corner: a little above and left of the Authorize button's middle (64%, 79.5%).
  const pointer = {
    rest: { left: 80, top: 96 },
    hover: { left: 63, top: 78 },
    click: { left: 63, top: 78 },
    done: { left: 63, top: 78 },
    reset: { left: 80, top: 96 },
  }[act];
  return (
    <Frame style={{ background: DISCORD_SIDE }}>
      <div className="absolute top-[8%] left-[20%] h-[84%] w-[60%] rounded-xl" style={{ background: DISCORD_BG }} />
      <div className={cn("absolute inset-0", EASE, done ? "scale-[0.97] opacity-0" : "opacity-100")}>
        <div className="absolute top-[15%] left-1/2 flex -translate-x-1/2 items-center gap-2">
          <span className="grid size-8 place-items-center rounded-full bg-signal text-[0.6rem] font-black text-ink">SK</span>
          <span className="flex gap-0.5">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-1 rounded-full bg-paper/30" />
            ))}
          </span>
          <span className="size-8 rounded-full" style={{ background: "linear-gradient(135deg,#ff9a3d,#ff3d77)" }} />
        </div>
        <p className="absolute top-[35%] right-[22%] left-[22%] text-center text-[0.65rem] leading-snug text-mist">
          <span className="block text-[0.75rem] font-semibold text-paper">SideKick</span>
          {t("wants to access your Discord account")}
        </p>
        <p className="absolute top-[55%] right-[24%] left-[24%] flex items-center gap-1.5 text-[0.6rem] text-paper">
          <Check className="size-3 shrink-0 text-[#23a55a]" /> {t("See your username and avatar")}
        </p>
        <span className="absolute top-[75%] left-[26%] grid h-[9%] w-[22%] place-items-center rounded text-[0.6rem] text-paper">
          {t("Cancel")}
        </span>
        <span
          className={cn(
            "absolute top-[75%] left-[52%] grid h-[9%] w-[24%] place-items-center rounded text-[0.6rem] font-semibold text-white transition-[background-color,scale] duration-150",
            pressed ? "scale-95 bg-[#4752c4]" : "bg-[#5865f2]",
          )}
        >
          {t("Authorize")}
        </span>
      </div>
      <div
        className={cn(
          "absolute top-1/2 left-1/2 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2",
          EASE,
          done ? "scale-100 opacity-100" : "scale-75 opacity-0",
        )}
      >
        <span className="grid size-10 place-items-center rounded-full bg-[#23a55a] text-white">
          <Check className="size-5" strokeWidth={3} />
        </span>
        <span className="text-[0.7rem] font-semibold text-paper">{t("Discord connected")}</span>
      </div>
      <Pointer at={pointer} pressed={pressed} />
    </Frame>
  );
}

const LANYARD_ACTS = [
  ["rest", 900],
  ["join", 1300],
  ["seen", 2200],
  ["reset", 400],
] as const;

/** The server list: Lanyard joins it and its light comes on. */
export function LanyardStage() {
  const act = useActs(LANYARD_ACTS, true, "seen");
  const joined = act === "join" || act === "seen";
  return (
    <Frame style={{ background: DISCORD_BG }}>
      <div className="absolute inset-y-0 left-0 flex w-[16%] flex-col items-center gap-2 py-[5%]" style={{ background: DISCORD_SIDE }}>
        <span className="size-7 rounded-xl" style={{ background: BLURPLE }} />
        <span className="h-px w-5 bg-paper/15" />
        {["#f5c518", "#2bd2ff", "#ff5ea8"].map((c) => (
          <span key={c} className="size-7 rounded-full opacity-80" style={{ background: c }} />
        ))}
        <span
          className={cn(
            "relative grid size-7 place-items-center rounded-full bg-[#ff7a59] text-[0.6rem] font-bold text-white",
            EASE,
            joined ? "scale-100 opacity-100" : "scale-50 opacity-0",
          )}
        >
          L
          <span
            className={cn(
              "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-[#1e1f22] transition-colors duration-500",
              act === "seen" ? "bg-[#23a55a] motion-safe:animate-[glow-breathe_1.4s_ease-in-out_infinite]" : "bg-paper/30",
            )}
          />
        </span>
      </div>
      <div className="absolute top-[12%] right-[6%] left-[22%] flex flex-col gap-2">
        <span className="text-[0.65rem] font-semibold text-paper">Lanyard</span>
        <span className="text-[0.55rem] leading-snug text-mist">
          {t("Lanyard reads your Discord activity only while you are on its server.")}
        </span>
        <span
          className={cn(
            "mt-2 flex items-center gap-1.5 self-start rounded-full px-2 py-1 text-[0.55rem] font-semibold text-white",
            EASE,
            act === "seen" ? "bg-[#23a55a]" : "bg-paper/10",
          )}
        >
          <Music2 className="size-3" /> {act === "seen" ? t("Your activity is visible") : t("Waiting…")}
        </span>
      </div>
    </Frame>
  );
}

const TYPE_MS = 140;

/** Their Discord profile, with the code typed into the custom status letter by letter. */
export function CodeStage({ code, username }: { code: string; username?: string }) {
  const [typed, setTyped] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setTyped(code.length);
    const timer = setTimeout(() => setTyped((n) => (n > code.length + 12 ? 0 : n + 1)), TYPE_MS);
    return () => clearTimeout(timer);
  }, [typed, code.length]);
  const shown = code.slice(0, Math.min(typed, code.length));
  return (
    <Frame style={{ background: DISCORD_BG }} className="grid place-items-center">
      <div className="w-[70%] overflow-hidden rounded-xl" style={{ background: DISCORD_SIDE }}>
        <div className="h-10" style={{ background: `linear-gradient(135deg, ${BLURPLE}, #9146ff)` }} />
        <div className="relative px-3 pb-3">
          <span
            className="absolute -top-5 size-10 rounded-full border-4 border-[#1e1f22]"
            style={{ background: "linear-gradient(135deg,#ff9a3d,#ff3d77)" }}
          />
          <p className="pt-6 text-xs font-semibold text-paper">{username ?? "vesna_live"}</p>
          <div className="mt-2 rounded-md bg-black/25 px-2 py-1.5">
            <p className="text-[0.5rem] font-semibold tracking-wide text-mist uppercase">{t("Custom status")}</p>
            <p className="font-mono text-sm font-semibold text-paper">
              {shown}
              <span className="ml-px inline-block h-3.5 w-px translate-y-0.5 bg-paper motion-safe:animate-[glow-breathe_1s_steps(2)_infinite]" />
            </p>
          </div>
        </div>
      </div>
    </Frame>
  );
}

/** The Discord account the code was found on, for the streamer to recognise. */
export function ConfirmStage({ username, avatarUrl }: { username: string; avatarUrl: string | null }) {
  return (
    <div className="relative flex flex-col items-center gap-4">
      <span
        aria-hidden
        className="absolute top-2 size-40 rounded-full bg-[#5865f2]/25 blur-2xl motion-safe:animate-[glow-breathe_3.2s_ease-in-out_infinite]"
      />
      <span className="relative motion-safe:animate-[wiz-ring_620ms_var(--ease-out-quick)_both]">
        <Avatar src={avatarUrl} name={username} size={128} />
        <span className="absolute -right-1 -bottom-1 grid size-9 place-items-center rounded-full bg-[#5865f2] text-white ring-4 ring-graphite">
          <Check className="size-5" strokeWidth={3} />
        </span>
      </span>
      <span className="relative text-lg font-semibold text-paper">{username}</span>
    </div>
  );
}

/** The streamer's song on a spinning record, or a record waiting for one. */
export function SongStage({ song }: { song: NowPlaying | null | undefined }) {
  return (
    <div className="relative flex flex-col items-center gap-5">
      <span
        aria-hidden
        className={cn(
          "absolute top-4 size-48 rounded-full blur-3xl transition-colors duration-700 motion-safe:animate-[glow-breathe_3.2s_ease-in-out_infinite]",
          song ? "bg-[#1db954]/30" : "bg-paper/10",
        )}
      />
      <span
        className={cn(
          "relative transition-[opacity,scale] duration-700 ease-out-quick",
          song ? "scale-100 opacity-100" : "scale-90 opacity-60",
        )}
      >
        <Record song={song ?? null} size={200} />
      </span>
      <span className="relative flex min-h-10 flex-col items-center text-center">
        {song ? (
          <span key={song.track} className="flex flex-col items-center motion-safe:animate-[rise-in_460ms_var(--ease-out-quick)_both]">
            <span className="text-sm font-semibold text-paper">{song.track}</span>
            <span className="text-xs text-mist">{song.artist}</span>
          </span>
        ) : (
          <span className="text-xs text-fog">{t("Waiting for the first song…")}</span>
        )}
      </span>
    </div>
  );
}

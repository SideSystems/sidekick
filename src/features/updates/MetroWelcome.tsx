import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { readPersisted, writePersisted } from "@/lib/persist";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { MetroArt } from "@/app/MetroScene";
import { duckLiveAudio } from "@/features/player/playbackStats";
import { artScale } from "@/app/leafFall";
import { logoPieces, polygon } from "./metroShards";
import { geigerWav } from "./geiger";

const STORAGE_KEY = "metro-welcome";

/**
 * The opening runs on the clip (public/themes/metro/intro.mp4): the last 19 s of the game's official short film, its music
 * running on past the picture, through the dark, to its hit and on to the trailer's end (nothing cut). Each act starts at a time
 * of the clip, in s, so the picture and the logo stay on the music whatever the machine: the film with the story told over
 * it; black; the logo's shards fly together and slam on the music's hit; the camera pulls back to the whole key art.
 */
const CUES = [
  ["film", 0],
  ["black", 19.2],
  ["logo", 27.95],
  ["reveal", 29.5],
  ["open", 31.8],
] as const;
type Act = "dark" | (typeof CUES)[number][0];
/** The music's hit, where the shards land. */
const HIT_S = 29.1;
/** The story over the film, from and to (s): the official premise; then, on black, the film's last words. */
const LINES: ReadonlyArray<readonly [number, number, string]> = [
  [0.8, 5, "Moscow. The year is 2039."],
  [6.2, 11, "The survivors of a nuclear war live in the tunnels of the Metro."],
  [12.4, 18.4, "The Stranger goes back down, to the place he swore never to return to."],
  [20.4, 22.9, "You know the voices won't stop."],
  [23.3, 25.2, "The question is…"],
  // Between asterisks, in the orange.
  [25.5, 27.7, "Will *you*?"],
];

/** The credits on black before the film, each line from and for (ms); the film starts after them. */
const CREDITS: ReadonlyArray<readonly [number, number, string]> = [
  [500, 2600, "SideKick presents"],
  [3300, 3000, "At the request of Linux developer Airsane"],
];
const PREROLL_MS = 6900;
/** The camera's pull back from the logo to the whole key art, in ms. */
const REVEAL_MS = 2600;
const LEAVE_MS = 600;
/** The clip must start within this, or the announcement opens without it. */
const LOAD_MS = 4000;
/** The trailer is mixed loud; this is a twentieth of it. */
const VOLUME = 0.05;
/** The Geiger counter ticking under the credits, quickening to the film; as loud as the film. */
const GEIGER_VOLUME = 0.06;
/** Held this long, the skip key (or the button) skips the opening, as in games. */
const HOLD_MS = 1000;
/** Where the logo is in the key art (1600 × 900 units): Home has it there, so this one lands right on it. */
const LOGO = { left: 602, top: 525, width: 394, height: 136 };
/** How close the camera is on the logo as it slams together, before it pulls back. */
const LOGO_ZOOM = 2.3;
/** The shards fly for this long, the last setting off by the most of their delays (metroShards.ts), all in place by the hit. */
const SHARD_MS = 750;

const useMetro = create<{ open: boolean; preview: boolean; leaving: boolean }>(() => ({ open: false, preview: false, leaving: false }));
/** Where it goes on to instead of the next announcement: the release notes when it opens the update, nowhere from the theme picker. */
let then: (() => void) | null = null;

/** Where it leads when it closes: the Ghost of Tsushima announcement (which goes on to the rest), or its preview. */
function next(preview: boolean): void {
  void import("./TsushimaWelcome").then((m) => (preview ? m.previewTsushimaWelcome() : m.offerTsushimaWelcome()));
}

/**
 * The first thing after the update that brought the Metro 2039 theme, before the release notes (`notes`), so they do not give
 * it away: its announcement, once, whatever theme is on. Anyone who already saw it goes straight to the notes.
 */
export async function openUpdateWithMetro(notes: () => void): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return notes();
  then = notes;
  useMetro.setState({ open: true, preview: false, leaving: false });
}

/** In the announcements after the release notes: by then it was seen (openUpdateWithMetro), so it goes straight on. */
export async function offerMetroWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useMetro.setState({ open: true, preview: false, leaving: false });
}

/** Opens the announcement to see how it looks; remembers and changes nothing. `alone`, from the theme picker: for real (its buttons switch the theme), with nothing after it. */
export function previewMetroWelcome(alone = false): void {
  then = alone ? () => undefined : null;
  useMetro.setState({ open: true, preview: !alone, leaving: false });
}

/** `theme`: what to switch to on the way out, or null to leave the look as it is. */
function close(theme: "metro" | "kick" | null): void {
  const { preview, leaving } = useMetro.getState();
  if (leaving) return;
  if (!preview) {
    if (theme) updateSettings(theme === "metro" ? { theme, themeArt: true } : { theme });
    void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  }
  // It fades into the app: with the theme just turned on, into the same picture on Home.
  useMetro.setState({ leaving: true });
  setTimeout(() => {
    useMetro.setState({ open: false });
    const go = then;
    then = null;
    if (go) go();
    else next(preview);
  }, LEAVE_MS);
}

export function MetroWelcome() {
  const open = useMetro((s) => s.open);
  return open ? createPortal(<Announcement />, document.body) : null;
}

/** The theme's own orange and hard corners, and the unit its art is laid out in (index.css), whatever theme is on. */
const THEME = {
  "--art": "max(100vw / 1600, 100vh / 900)",
  "--color-signal": "#ff7a1f",
  "--color-signal-hover": "#ff9443",
  "--color-signal-dim": "#d65e0c",
  "--color-signal-ink": "#160800",
  "--radius-lg": "3px",
} as CSSProperties;
/** A style, not a class: tailwind-merge would take a font-[…] class for a weight and drop it. */
const STENCIL: CSSProperties = { fontFamily: "'Big Shoulders Stencil', Bahnschrift, sans-serif" };

const actAt = (time: number): Act => CUES.reduce<Act>((act, [name, from]) => (time >= from ? name : act), "dark");

/**
 * The clip and where it is: the act, and the time for the lines over it. Skipping (or reduced motion, or a clip that will not
 * play) goes straight to the announcement; what is left of the music fades away.
 */
function useClip(): { video: RefObject<HTMLVideoElement | null>; act: Act; time: number; skip: () => void } {
  const video = useRef<HTMLVideoElement>(null);
  const reduce = useMemo(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches, []);
  const [act, setAct] = useState<Act>(reduce ? "open" : "dark");
  const [time, setTime] = useState(0);
  const skipped = useRef(reduce);
  const geiger = useRef<HTMLAudioElement | null>(null);
  // The same function for the whole run, so a hold timer waiting on it is not reset by every frame.
  const skip = useCallback(() => {
    if (skipped.current) return;
    skipped.current = true;
    setAct("open");
    geiger.current?.pause();
    const v = video.current;
    if (!v || v.paused) return;
    // The music fades rather than stops dead.
    const fade = setInterval(() => {
      v.volume = Math.max(0, v.volume - VOLUME / 12);
      if (v.volume === 0) {
        clearInterval(fade);
        v.pause();
      }
    }, 40);
  }, []);
  useEffect(() => {
    const v = video.current;
    if (!v || skipped.current) return;
    v.volume = VOLUME;
    const seconds = PREROLL_MS / 1000;
    const url = URL.createObjectURL(geigerWav(seconds, (t) => 1.5 + 22 * (t / seconds) ** 2));
    const ticks = (geiger.current = new Audio(url));
    ticks.volume = GEIGER_VOLUME;
    // Muted or refused, the credits go on in silence.
    ticks.play().catch(() => undefined);
    const giveUp = setTimeout(skip, PREROLL_MS + LOAD_MS);
    // After the credits on black (Credits). With sound; where it may not start with sound, without. Only a refusal to play
    // sound mutes it: a play cut short by a pause (React's dev double run, leaving) is no reason to.
    const start = setTimeout(() => {
      ticks.pause();
      void v.play().catch((error: unknown) => {
        if (!(error instanceof DOMException && error.name === "NotAllowedError")) return;
        v.muted = true;
        return v.play().catch(skip);
      });
    }, PREROLL_MS);
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      if (skipped.current || v.paused) return;
      clearTimeout(giveUp);
      setTime(v.currentTime);
      setAct(actAt(v.currentTime));
    };
    frame = requestAnimationFrame(follow);
    v.addEventListener("error", skip);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(giveUp);
      clearTimeout(start);
      v.removeEventListener("error", skip);
      v.pause();
      ticks.pause();
      URL.revokeObjectURL(url);
    };
    // Once, for the clip mounted with it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return { video, act, time, skip };
}

/**
 * "Metro 2039" over the whole window: the film, then the theme's key art with its embers and snow, logo and all, and the news
 * on the right, in the ruins. With the theme already on it offers the way back to Kick green; otherwise it offers to turn it on.
 */
function Announcement() {
  const on = useSettings((s) => s.theme === "metro");
  const leaving = useMetro((s) => s.leaving);
  const { video, act, time, skip } = useClip();
  // A stream left playing under it is muted while it is open, so the two do not talk over each other.
  useEffect(() => duckLiveAudio(), []);
  // The music runs on under the news; on the way out it fades with the picture.
  useEffect(() => {
    if (leaving) skip();
  }, [leaving, skip]);
  const opening = act !== "open";
  // The theme may turn on as this fades out; what it says stays.
  const [wasOn] = useState(on);

  // Skipping, as in games: hold Space or Escape (or the button) until the ring fills; letting go before empties it again.
  const [holding, setHolding] = useState(false);
  useEffect(() => {
    if (!holding || !opening) return;
    const timer = setTimeout(skip, HOLD_MS);
    return () => clearTimeout(timer);
  }, [holding, opening, skip]);

  useEffect(() => {
    const hold = (key: string) => key === " " || key === "Escape";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Tab") return;
      // Nothing behind it hears the keys.
      event.stopPropagation();
      if (opening) {
        event.preventDefault();
        // Not the key still held from closing the release notes.
        if (!event.repeat && hold(event.key)) setHolding(true);
        return;
      }
      // Not Escape still held from skipping.
      if (event.key === "Escape" && !event.repeat) close(null);
      if (event.key === "Enter" && !(event.target instanceof HTMLButtonElement)) close(wasOn ? null : "metro");
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (hold(event.key)) setHolding(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [opening, wasOn]);

  const enter = (delay: number): CSSProperties => ({ animationDelay: `${delay}ms` });
  const ENTER = "motion-safe:animate-[cut-words_700ms_var(--ease-out-quick)_both]";
  const framed = act === "dark" || act === "film" || act === "black" || act === "logo";
  const line = act === "film" || act === "black" ? LINES.find(([from, to]) => time >= from && time < to) : undefined;
  // On black the words take the middle of the screen, the last question a screen of its own.
  const alone = line?.[2] === "Will *you*?";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Metro 2039"
      className={cn(
        "fixed inset-0 z-[190] overflow-hidden bg-black transition-opacity duration-[600ms]",
        leaving && "pointer-events-none opacity-0",
      )}
      style={THEME}
    >
      {(act === "logo" || act === "reveal" || act === "open") && <Finale act={act} />}
      {/* The clip's sound plays on after its picture, under the logo, so it stays mounted; only the film is seen. */}
      <video
        ref={video}
        // Versioned: the webview keeps pieces of a clip it played, and mixed with a changed file they will not decode.
        src="/themes/metro/intro.mp4?v=2"
        preload="auto"
        playsInline
        className={cn("absolute inset-0 size-full object-cover", act !== "film" && "invisible")}
      />
      {line && (
        <p
          key={line[2]}
          className={cn(
            "absolute inset-x-0 mx-auto max-w-[min(1100px,80vw)] animate-[metro-line_var(--line)_ease-out_both] text-center text-balance text-[1.9rem] leading-tight font-extrabold tracking-[0.14em] text-[#f1f3f6] uppercase [text-shadow:0_2px_24px_rgb(0_0_0/0.95)]",
            act === "black" ? "inset-y-0 my-auto h-fit" : "bottom-[15vh]",
            alone && "text-[4.5rem] tracking-[0.2em]",
          )}
          style={{ ...STENCIL, "--line": `${(line[1] - line[0]) * 1000}ms` } as CSSProperties}
        >
          {t(line[2])
            .split("*")
            .map((part, i) =>
              i % 2 ? (
                <span key={i} className="text-signal">
                  {part}
                </span>
              ) : (
                part
              ),
            )}
        </p>
      )}
      {act === "dark" &&
        CREDITS.map(([from, length, text]) => (
          <p
            key={text}
            className="absolute inset-0 m-auto h-fit animate-[metro-line_var(--line)_ease-out_both] text-center text-[1.6rem] font-bold tracking-[0.5em] text-[#c9ced6] uppercase"
            style={{ ...STENCIL, "--line": `${length}ms`, animationDelay: `${from}ms` } as CSSProperties}
          >
            {t(text)}
          </p>
        ))}
      {opening && <Grain />}
      {opening && <HoldToSkip holding={holding} onHold={setHolding} video={video} />}
      {/* The picture's edges in shadow, as through a lens. */}
      {opening && (
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_50%,rgb(0_0_0/0.6))]" />
      )}
      {/* Black bars, as in a cinema; they open as the camera pulls back. */}
      {["top-0", "bottom-0"].map((edge) => (
        <div
          key={edge}
          className={cn(
            "pointer-events-none absolute inset-x-0 bg-black transition-[height] duration-[1400ms] ease-[cubic-bezier(0.6,0,0.2,1)]",
            edge,
            framed ? "h-[11vh]" : "h-0",
          )}
        />
      ))}
      {act === "open" && (
        <div className="absolute right-12 bottom-10 flex w-[min(520px,33vw)] flex-col gap-5">
          <div className={cn("flex flex-col gap-1.5", ENTER)} style={enter(100)}>
            <h2
              className="text-[3rem] leading-[0.95] font-extrabold tracking-[0.02em] text-[#f1f3f6] uppercase [text-shadow:0_2px_20px_rgb(0_0_0/0.8)]"
              style={STENCIL}
            >
              {t("Something stirs in the tunnels")}
            </h2>
            <p className="text-base text-[#c9ced6]">
              {wasOn ? t("SideKick now wears Metro 2039, and it is on:") : t("SideKick can now wear Metro 2039:")}
            </p>
          </div>
          <ul className={cn("flex flex-col gap-3", ENTER)} style={enter(250)}>
            {[
              t("Embers rising from the fire and snow drifting in from the ruins"),
              t("A Home page laid out anew over the key art, with a countdown to the release"),
              t("Stencil lettering and the orange of the flames"),
            ].map((item) => (
              <li key={item} className="border-l-2 border-[#ff7a1f] pl-3 text-[0.8125rem] leading-snug text-[#f1f3f6]">
                {item}
              </li>
            ))}
          </ul>
          <div className={cn("flex flex-col gap-3 pt-1", ENTER)} style={enter(400)}>
            <p className="text-xs text-[#9aa1ab]">{t("You can switch it off any time in Settings, General, Appearance.")}</p>
            <div className="flex shrink-0 gap-2">
              {/* Whatever theme they have stays; with this one already on, there is nothing to keep. */}
              {!wasOn && (
                <Button variant="ghost" onClick={() => close(null)}>
                  {t("Keep my current theme")}
                </Button>
              )}
              <Button variant="primary" onClick={() => close(wasOn ? null : "metro")} className="px-6">
                {wasOn ? t("Let's go") : t("Turn on the theme")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The end of the opening and the announcement's backdrop: in the black, close on the logo, its shards fly together and slam
 * on the music's hit, fire showing through the cracks; then the camera pulls back from it to the whole key art, the logo
 * landing on the one in the art, and the embers and snow start. Skipped to, it is the still key art at once.
 */
function Finale({ act }: { act: "logo" | "reveal" | "open" }) {
  const camera = useRef<HTMLDivElement>(null);
  const [impact, setImpact] = useState(act !== "logo");
  const s = artScale(window.innerWidth, window.innerHeight);
  const center = `${(LOGO.left + LOGO.width / 2) * s}px ${(LOGO.top + LOGO.height / 2) * s}px`;
  useEffect(() => {
    if (act !== "logo") return setImpact(true);
    const timer = setTimeout(() => setImpact(true), (HIT_S - CUES[2][1]) * 1000);
    return () => clearTimeout(timer);
  }, [act]);
  // The pull back runs to its end whatever the act does meanwhile: cut short, the picture would jump.
  const pulled = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (act !== "reveal" || pulled.current) return;
    pulled.current = camera.current!.animate([{ transform: `scale(${LOGO_ZOOM})` }, { transform: "scale(1)" }], {
      duration: REVEAL_MS,
      easing: "cubic-bezier(0.7, 0, 0.15, 1)",
      fill: "forwards",
    });
  }, [act]);
  useEffect(() => () => pulled.current?.cancel(), []);
  const logo: CSSProperties = { left: LOGO.left * s, top: LOGO.top * s, width: LOGO.width * s, height: LOGO.height * s };
  return (
    <div className="absolute inset-0 isolate overflow-hidden">
      <div
        ref={camera}
        className={cn("absolute inset-0 isolate", act === "logo" && impact && "animate-[metro-slam_500ms_linear_both]")}
        style={{ transformOrigin: center, transform: act === "logo" ? `scale(${LOGO_ZOOM})` : undefined }}
      >
        <MetroArt ash={act !== "logo"} />
        <div className={cn("absolute inset-0 bg-black transition-opacity duration-[700ms]", act !== "logo" && "opacity-0")} />
        {/* The fire behind the logo, seen through its cracks once the shards are in place; it dies down as the camera pulls back. */}
        {impact && (
          <div
            className={cn(
              "absolute bg-[#ff6a10] blur-[14px] transition-opacity duration-[1600ms]",
              act === "open" ? "opacity-0" : act === "reveal" ? "opacity-30" : "opacity-100",
            )}
            style={logo}
          />
        )}
        <LogoShards style={logo} impact={impact} />
      </div>
      {act === "logo" && impact && (
        <div className="absolute inset-0 animate-[metro-cut_700ms_ease-out_both] bg-[radial-gradient(circle_at_50%_60%,#fff3d6,#ff7a1f_30%,transparent_75%)]" />
      )}
      {/* Darker on the right, in the ruins, for the news: clear of the soldier and the logo. */}
      {act === "open" && (
        <div className="absolute inset-0 bg-[linear-gradient(90deg,transparent_52%,rgb(10_11_13/0.7)_68%,rgb(10_11_13/0.92))] motion-safe:animate-[fade-in_1000ms_ease-out_both]" />
      )}
    </div>
  );
}

/** The logo in shards flying together from all round, towards the viewer and into place. Whole once `impact`. */
function LogoShards({ style, impact }: { style: CSSProperties; impact: boolean }) {
  const pieces = useMemo(() => logoPieces(9, 3), []);
  const box = useRef<HTMLDivElement>(null);
  // Once, on mounting: the shards fly in only at the start of the logo's act; skipped there, it is whole at once.
  const whole = useRef(impact);
  useLayoutEffect(() => {
    if (whole.current) return;
    const width = box.current!.clientWidth;
    // All in place by the hit: the last one sets off this much later than the first.
    const lead = (HIT_S - CUES[2][1]) * 1000 - SHARD_MS - Math.max(...pieces.map((p) => p.delay));
    const runs = Array.from(box.current!.children).map((piece, i) => {
      const p = pieces[i]!;
      return piece.animate(
        [
          { transform: `translate(${p.dx * width}px, ${p.dy * width}px) rotate(${p.turn}deg) scale(2.2)`, opacity: 0 },
          { opacity: 1, offset: 0.35 },
          { transform: "none", opacity: 1 },
        ],
        { duration: SHARD_MS, delay: lead + p.delay, easing: "cubic-bezier(0.55, 0, 0.9, 0.4)", fill: "both" },
      );
    });
    return () => runs.forEach((run) => run.cancel());
  }, [pieces]);
  return (
    <div
      ref={box}
      className={cn("absolute", impact ? "animate-[metro-logo_900ms_ease-out_both]" : "drop-shadow-[0_0_10px_rgb(255_106_16/0.8)]")}
      style={style}
    >
      {pieces.map((piece, i) => (
        <img
          key={i}
          src="/themes/metro/logo.webp"
          alt=""
          draggable={false}
          className="absolute inset-0 size-full"
          style={{ clipPath: polygon(piece.points) }}
        />
      ))}
    </div>
  );
}

/** "Hold to skip" in the bottom right corner, its ring filling while Space, Escape or the button itself is held. */
function HoldToSkip({
  holding,
  onHold,
  video,
}: {
  holding: boolean;
  onHold: (held: boolean) => void;
  video: RefObject<HTMLVideoElement | null>;
}) {
  const ring = 2 * Math.PI * 15;
  const left = useTimeLeft(video);
  return (
    <button
      type="button"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        onHold(true);
      }}
      onPointerUp={() => onHold(false)}
      onPointerCancel={() => onHold(false)}
      className={cn(
        "absolute right-8 bottom-[calc(11vh+20px)] z-10 flex items-center gap-3 rounded-full py-1.5 pr-4 pl-1.5 text-[0.8125rem] font-semibold text-[#c9ced6] transition-opacity duration-300",
        holding ? "opacity-100" : "opacity-60 hover:opacity-100",
      )}
      style={STENCIL}
    >
      <span className="relative size-6">
        <svg viewBox="0 0 36 36" className="absolute inset-0 size-full -rotate-90">
          <circle cx="18" cy="18" r="15" fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="2.5" />
          <circle
            cx="18"
            cy="18"
            r="15"
            fill="none"
            stroke="#ff7a1f"
            strokeWidth="2.5"
            strokeDasharray={ring}
            strokeDashoffset={holding ? 0 : ring}
            style={{ transition: holding ? `stroke-dashoffset ${HOLD_MS}ms linear` : "stroke-dashoffset 250ms ease-out" }}
          />
        </svg>
      </span>
      <span className="tracking-[0.18em] uppercase">{t("Hold Space to skip")}</span>
      {/* How long is left, so it is clear there is not much to sit through. */}
      <span className="border-l border-white/20 pl-3 tracking-[0.12em] text-[#ff9443] tabular-nums">
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
      </span>
    </button>
  );
}

/** Whole seconds until the news: on the clock before the film starts, then on the film itself. */
function useTimeLeft(video: RefObject<HTMLVideoElement | null>): number {
  const openS = CUES[CUES.length - 1]![1];
  const [start] = useState(() => performance.now());
  const measure = () => {
    const v = video.current;
    const s = v && v.currentTime > 0 ? openS - v.currentTime : PREROLL_MS / 1000 + openS - (performance.now() - start) / 1000;
    return Math.max(0, Math.ceil(s));
  };
  const [left, setLeft] = useState(measure);
  useEffect(() => {
    const timer = setInterval(() => setLeft(measure()), 250);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return left;
}

/** Film grain over the opening: a tile of noise drawn once, flicked about so it never stands still. */
function Grain() {
  const url = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const g = canvas.getContext("2d");
    if (!g) return "";
    const image = g.createImageData(256, 256);
    for (let i = 0; i < image.data.length; i += 4) {
      const v = Math.random() * 255;
      image.data[i] = image.data[i + 1] = image.data[i + 2] = v;
      image.data[i + 3] = 255;
    }
    g.putImageData(image, 0, 0);
    return canvas.toDataURL();
  }, []);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute -inset-[256px] animate-[metro-grain_400ms_steps(4)_infinite] opacity-[0.09] mix-blend-overlay"
      style={{ backgroundImage: `url(${url})` }}
    />
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("metro-welcome", MetroWelcome);

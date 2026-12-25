import { useEffect, useRef, useState, type ReactNode } from "react";
import { Music, RotateCcw } from "lucide-react";
import { ExternalLink } from "@/components/animate-ui/icons/external-link";
import { openExternal } from "@/lib/open";
import { useUi } from "@/app/ui";
import { ShazamLogo } from "@/components/ShazamLogo";
import { SocialIcon } from "@/components/SocialIcon";
import { describeError } from "@/kick/errors";
import { songLinks, type RecognizedSong } from "@/kick/thirdParty/shazam";
import { cn } from "@/lib/cn";
import { logToFile } from "@/lib/logger";
import { LISTEN_SECONDS, ListenError, listenForSong, type SongSource } from "@/features/integrations/listen";
import { t } from "@/i18n";

const SHAZAM_BLUE = "#0088ff";

type State =
  { kind: "idle" } | { kind: "listening"; startedAt: number } | { kind: "found"; song: RecognizedSong } | { kind: "note"; text: string };

const LINK_LOOK = {
  spotify: <SocialIcon platform="spotify" className="size-4 text-[#1db954]" />,
  apple: <Music className="size-4 text-[#fa243c]" />,
  youtube: <SocialIcon platform="youtube" className="size-4 text-[#ff0000]" />,
} as const;

const LINK_BUTTON =
  "flex h-8 items-center gap-2 rounded-lg bg-raised px-2.5 text-xs font-medium [[data-bp]_&]:h-12 [[data-bp]_&]:gap-3 [[data-bp]_&]:rounded-2xl [[data-bp]_&]:px-4 [[data-bp]_&]:text-lg text-mist ring-1 ring-white/[0.06] transition-[color,box-shadow] duration-150 hover:text-paper hover:ring-white/20";

/**
 * The Shazam mark among the player's buttons: one click listens to the stream for a few seconds, and a card opens with the song's cover,
 * its name and artist, and where to hear it. Closing the card keeps the answer, and the logo stays lit while it is there.
 */
export function ShazamMenu({
  buttonClass,
  onMenuOpenChange,
  source,
}: {
  buttonClass: string;
  onMenuOpenChange(open: boolean): void;
  /** What to listen to. */
  source: SongSource;
}) {
  // In Big Picture the answer shows beside the button, and the card with the links opens only from a found song.
  const bigPicture = useUi((s) => s.bigPicture);
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ kind: "idle" });
  const rootRef = useRef<HTMLDivElement>(null);
  const abort = useRef<AbortController | null>(null);
  const seconds = useSeconds(state.kind === "listening" ? state.startedAt : null);

  // The page goes away or another player takes over: stop listening, and what was found is not about the new one.
  useEffect(
    () => () => {
      abort.current?.abort();
      setState({ kind: "idle" });
    },
    [source],
  );

  useEffect(() => {
    onMenuOpenChange(open);
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onMenuOpenChange]);

  const listen = async () => {
    const controller = new AbortController();
    abort.current = controller;
    setState({ kind: "listening", startedAt: Date.now() });
    try {
      const song = await listenForSong(controller.signal, source);
      setState(song ? { kind: "found", song } : { kind: "note", text: t("Shazam does not know this one.") });
    } catch (error) {
      if (controller.signal.aborted) return;
      logToFile("warn", `shazam: ${error instanceof Error ? error.message : String(error)}`);
      setState({
        kind: "note",
        text: error instanceof ListenError ? error.message : t("Shazam failed. {v1}", { v1: describeError(error) }),
      });
    }
  };
  const stop = () => {
    abort.current?.abort();
    setState({ kind: "idle" });
  };
  const toggle = () => {
    if (bigPicture) {
      if (state.kind === "found") setOpen(!open);
      else if (state.kind === "listening") stop();
      else void listen();
      return;
    }
    // Opening with nothing to show starts listening at once.
    if (!open && (state.kind === "idle" || state.kind === "note")) void listen();
    setOpen(!open);
  };

  const listening = state.kind === "listening";
  return (
    <div ref={rootRef} className="relative flex items-center [[data-bp]_&]:gap-3">
      {bigPicture && <Readout state={state} seconds={seconds} onOpen={toggle} />}
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("What song is this?")}
        title={state.kind === "found" ? `${state.song.title} · ${state.song.artist}` : t("What song is this? (Shazam)")}
        className={cn(buttonClass, listening && "animate-pulse")}
        style={state.kind === "found" || listening ? { color: SHAZAM_BLUE } : undefined}
      >
        <ShazamLogo className="size-[18px]" />
      </button>
      {open && (!bigPicture || state.kind === "found") && (
        <div
          role="dialog"
          aria-label={t("Shazam")}
          data-player-popout
          className="absolute right-0 bottom-11 w-72 [[data-bp]_&]:w-[31rem] [[data-bp]_&]:overflow-hidden [[data-bp]_&]:p-0 rounded-xl border border-seam-strong bg-graphite p-3 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
        >
          {state.kind === "found" ? (
            bigPicture ? (
              <BigFound song={state.song} onAgain={() => void listen()} />
            ) : (
              <Found song={state.song} onAgain={() => void listen()} />
            )
          ) : (
            <div className="flex flex-col items-center gap-3 py-3 text-center">
              {listening ? (
                <>
                  <Sonar />
                  <p className="text-[0.8125rem] text-paper [[data-bp]_&]:text-xl">
                    {t("Listening…")} {Math.min(seconds, LISTEN_SECONDS)}s
                  </p>
                  <button type="button" onClick={stop} className="text-2xs text-fog hover:text-paper">
                    {t("Cancel")}
                  </button>
                </>
              ) : (
                <>
                  <ShazamLogo className="size-7 text-fog" />
                  <p className="text-[0.8125rem] text-mist [[data-bp]_&]:text-xl">
                    {state.kind === "note" ? state.text : t("Press to listen.")}
                  </p>
                  <button type="button" onClick={() => void listen()} className={cn(LINK_BUTTON, "text-paper")}>
                    {t("Try again")}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Big Picture: what Shazam is doing, beside its button: sound waves while it listens, then the song; a click opens the card. */
function Readout({ state, seconds, onOpen }: { state: State; seconds: number; onOpen(): void }) {
  if (state.kind === "idle") return null;
  if (state.kind === "listening") {
    return (
      <span
        role="status"
        className="flex h-12 shrink-0 items-center gap-3 rounded-lg [text-shadow:0_1px_3px_rgb(0_0_0/0.6),0_2px_16px_rgb(0_0_0/0.85)] pr-5 pl-4 text-lg font-medium whitespace-nowrap motion-safe:animate-[bp-popout_240ms_cubic-bezier(.2,.9,.25,1)]"
        style={{ color: SHAZAM_BLUE }}
      >
        <span className="flex h-6 items-center gap-[3px] drop-shadow-[0_2px_8px_rgb(0_0_0/0.8)]" aria-hidden>
          {[0, 0.15, 0.3, 0.1, 0.25, 0.05, 0.2].map((delay, i) => (
            <span
              key={i}
              style={{ animationDelay: `${delay}s`, backgroundColor: SHAZAM_BLUE }}
              className="h-full w-[3px] origin-center rounded-lg motion-safe:animate-[bp-wave_0.9s_ease-in-out_infinite]"
            />
          ))}
        </span>
        {t("Listening…")} {Math.min(seconds, LISTEN_SECONDS)}s
      </span>
    );
  }
  if (state.kind === "note") {
    return (
      <span
        role="status"
        className="flex h-12 items-center rounded-lg [text-shadow:0_1px_3px_rgb(0_0_0/0.6),0_2px_16px_rgb(0_0_0/0.85)] px-5 text-lg whitespace-nowrap text-mist"
      >
        {state.text}
      </span>
    );
  }
  const { song } = state;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={t("Where to hear it")}
      className="flex h-12 max-w-[26rem] items-center gap-3 rounded-lg transition-colors duration-150 hover:bg-white/10 focus-visible:bg-white/10 [text-shadow:0_1px_3px_rgb(0_0_0/0.6),0_2px_16px_rgb(0_0_0/0.85)] py-0 pr-5 pl-1.5 text-left motion-safe:animate-[bp-popout_240ms_cubic-bezier(.2,.9,.25,1)]"
    >
      <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-md bg-raised shadow-[0_4px_14px_rgb(0_0_0/0.6)]">
        {song.cover ? (
          <img src={song.cover} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover" />
        ) : (
          <ShazamLogo className="size-5 text-fog" />
        )}
      </span>
      <span className="truncate text-lg font-semibold text-paper">
        {song.title}
        {song.artist && <span className="font-normal text-mist"> · {song.artist}</span>}
      </span>
    </button>
  );
}

/** The logo with rings leaving it like a ping, while the stream is listened to. */
function Sonar() {
  return (
    <span className="relative grid h-24 w-32 place-items-center" aria-hidden>
      {[0, 0.8, 1.6].map((delay) => (
        <span
          key={delay}
          style={{ animationDelay: `${delay}s`, borderColor: SHAZAM_BLUE }}
          className="absolute size-11 rounded-full border-2 opacity-0 motion-safe:animate-[sonar-ring_2.4s_cubic-bezier(.2,.6,.3,1)_infinite]"
        />
      ))}
      <ShazamLogo
        className="relative size-11 motion-safe:animate-[sonar-breathe_2.4s_ease-in-out_infinite]"
        style={{ color: SHAZAM_BLUE }}
      />
    </span>
  );
}

const BRAND = { spotify: "#1db954", apple: "#fa243c", youtube: "#ff3030", shazam: SHAZAM_BLUE } as const;

/** Big Picture's card: the cover blurred into the glass behind, the song large, and each place to hear it in its own colour. */
function BigFound({ song, onAgain }: { song: RecognizedSong; onAgain(): void }) {
  const links: { id: keyof typeof BRAND; label: string; url: string; icon: ReactNode }[] = songLinks(song).map((link) => ({
    id: link.id,
    label: link.label,
    url: link.url,
    icon: LINK_LOOK[link.id],
  }));
  if (song.url) {
    links.push({ id: "shazam", label: "Shazam", url: song.url, icon: <ExternalLink className="size-5" style={{ color: SHAZAM_BLUE }} /> });
  }
  return (
    <div className="relative">
      {song.cover && (
        <img
          src={song.cover}
          alt=""
          aria-hidden
          draggable={false}
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute -top-16 -left-16 size-96 scale-125 object-cover opacity-40 blur-3xl saturate-150"
        />
      )}
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-black/10 to-black/55" aria-hidden />
      <div className="relative flex flex-col gap-6 p-7">
        <div className="flex items-center gap-6">
          <span className="grid size-36 shrink-0 place-items-center overflow-hidden rounded-3xl bg-raised shadow-[0_24px_50px_-14px_rgb(0_0_0/0.9)] ring-1 ring-white/15">
            {song.cover ? (
              <img src={song.cover} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover" />
            ) : (
              <ShazamLogo className="size-10 text-fog" />
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-sm font-semibold tracking-[0.18em] uppercase" style={{ color: SHAZAM_BLUE }}>
              <ShazamLogo className="size-5" /> {t("Now playing")}
            </p>
            <p className="mt-2 line-clamp-2 text-3xl leading-tight font-bold text-paper" data-selectable>
              {song.title}
            </p>
            {song.artist && (
              <p className="mt-1 line-clamp-2 text-xl text-paper/70" data-selectable>
                {song.artist}
              </p>
            )}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {links.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => void openExternal(link.url)}
              style={{
                backgroundColor: `color-mix(in srgb, ${BRAND[link.id]} 16%, transparent)`,
                boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${BRAND[link.id]} 38%, transparent)`,
              }}
              className="flex h-14 items-center gap-3 rounded-2xl px-4 text-lg font-semibold text-paper transition-transform duration-150 hover:scale-[1.03]"
            >
              {link.icon}
              {t(link.label)}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onAgain}
          className="flex items-center gap-2 self-start rounded-full px-3 text-base text-paper/60 hover:text-paper"
        >
          <RotateCcw className="size-4" /> {t("Listen again")}
        </button>
      </div>
    </div>
  );
}

function Found({ song, onAgain }: { song: RecognizedSong; onAgain(): void }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg bg-raised [[data-bp]_&]:size-28 [[data-bp]_&]:rounded-2xl [[data-bp]_&]:shadow-[0_14px_30px_-10px_rgb(0_0_0/0.8)]">
          {song.cover ? (
            <img src={song.cover} alt="" draggable={false} referrerPolicy="no-referrer" className="size-full object-cover" />
          ) : (
            <ShazamLogo className="size-6 text-fog" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 text-[0.8125rem] leading-snug font-semibold text-paper [[data-bp]_&]:text-2xl" data-selectable>
            {song.title}
          </p>
          {song.artist && (
            <p className="mt-0.5 line-clamp-2 text-xs text-mist [[data-bp]_&]:mt-1 [[data-bp]_&]:text-lg" data-selectable>
              {song.artist}
            </p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {songLinks(song).map((link) => (
          <button
            key={link.id}
            type="button"
            onClick={() => void openExternal(link.url)}
            title={t("Find on {label}", { label: link.label })}
            className={LINK_BUTTON}
          >
            {LINK_LOOK[link.id]}
            {t(link.label)}
          </button>
        ))}
        {song.url && (
          <button type="button" onClick={() => void openExternal(song.url as string)} title={t("Open on Shazam")} className={LINK_BUTTON}>
            <ExternalLink animateOnHover animateOnTap className="size-4" style={{ color: SHAZAM_BLUE }} />
            {t("Shazam")}
          </button>
        )}
      </div>
      <button type="button" onClick={onAgain} className="self-start text-2xs text-fog hover:text-paper [[data-bp]_&]:text-base">
        {t("Listen again")}
      </button>
    </div>
  );
}

/** Whole seconds since `startedAt`, ticking while it is set. */
function useSeconds(startedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  return startedAt === null ? 0 : Math.floor((now - startedAt) / 1000);
}

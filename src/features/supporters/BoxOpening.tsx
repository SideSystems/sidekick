import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { X } from "@/components/animate-ui/icons/x";
import { useSession } from "@/features/auth/session";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { ART, LOOPS } from "./art";
import { rememberBoxes } from "./boxTime";
import { CardPreview } from "./CardPreview";
import { RARITY, Sample, SLOT_LABEL } from "./LookEditor";
import { DEFAULT_LOOK, LOOKS, PALETTES, type Look, type LookPiece, type Rarity } from "./looks";
import { saveSupport, supportError, type MySupport } from "./mySupport";
import { heartUrl } from "./SupporterHeart";
import type { Supporter } from "./supporters";

/** Out of a hundred; the same numbers as CHANCES in server/api/_box.js. */
export const CHANCES: Record<Rarity, number> = { common: 60, rare: 27, epic: 10, legendary: 3 };

export function Chances(): ReactElement {
  return (
    <ul aria-label={t("Chances")} className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-fog tabular">
      {(Object.keys(CHANCES) as Rarity[]).map((rarity) => (
        <li key={rarity} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-full" style={{ background: RARITY[rarity].color }} />
          {t(RARITY[rarity].label)} {CHANCES[rarity]} %
        </li>
      ))}
    </ul>
  );
}

/** The look with one piece put on. */
export function wear(look: Look, piece: LookPiece): Look {
  return { ...look, [piece.slot]: piece.id.slice(piece.slot.length + 1), ...(piece.slot === "name" && { flag: null }) };
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Loads the pictures of the pieces, so that the motion never waits for one. Not longer than half a second. */
function preload(pieces: readonly LookPiece[]): Promise<unknown> {
  const urls = pieces.flatMap((piece) => {
    const id = piece.id.slice(piece.slot.length + 1);
    if (piece.slot === "background") return LOOPS[id] ? [`/looks/${LOOPS[id]}.webp`] : [];
    return (ART[id] ?? []).filter((part) => part.startsWith(piece.slot)).map((part) => `/looks/${id}-${part}.svg`);
  });
  const loads = urls.map((src) =>
    Object.assign(new Image(), { src })
      .decode()
      .catch(() => undefined),
  );
  return Promise.race([Promise.all(loads), new Promise((done) => setTimeout(done, 500))]);
}

type Phase = "sealed" | "asking" | "playing" | "shown";
interface RevealProps {
  me: MySupport;
  preview: Supporter;
  name: string;
  avatarUrl: string | null;
  phase: Phase;
  piece: LookPiece | null;
  /** The pieces that pass before `piece`. */
  passing: readonly LookPiece[];
  onDone(): void;
}
export type BoxStyle = "wardrobe" | "pack";

/** Opens the daily boxes over the whole window. The server has drawn the piece before anything moves. */
export function BoxOpening(props: {
  me: MySupport;
  preview: Supporter;
  name: string;
  avatarUrl: string | null;
  style: BoxStyle;
  onClose(): void;
}): ReactElement {
  const { me, preview, name, avatarUrl, style, onClose } = props;
  const client = useQueryClient();
  const user = useSession((s) => s.user?.id);
  const [phase, setPhase] = useState<Phase>("sealed");
  const [piece, setPiece] = useState<LookPiece | null>(null);
  const [passing, setPassing] = useState<readonly LookPiece[]>([]);
  const [boxes, setBoxes] = useState(me.boxes);
  const [note, setNote] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const refresh = () => client.invalidateQueries({ queryKey: ["my-support"] });

  const open = async () => {
    // Two quick clicks are one opening.
    if (busy.current) return;
    busy.current = true;
    setNote(null);
    setPiece(null);
    wearIt.reset();
    setPhase("asking");
    try {
      const got = await call<{ piece: string | null; boxes: number }>("supporters_open");
      setBoxes(got.boxes);
      if (user !== undefined) rememberBoxes(user, { boxes: got.boxes, minutesToday: me.minutesToday });
      const found = LOOKS.find((look) => look.id === got.piece);
      if (!found) {
        setPhase("sealed");
        setNote(
          got.piece
            ? t("You got a look that is newer than this version. Update SideKick to see it.")
            : t("You already have every look. The box waits for new ones."),
        );
        return;
      }
      const others = LOOKS.filter((look) => look.slot === found.slot && look.id !== found.id && look.rarity);
      const strip = Array.from({ length: 16 }, () => others[Math.floor(Math.random() * others.length)]!).filter(
        (look, i, all) => look !== all[i - 1],
      );
      await preload([...strip, found]);
      setPassing(strip);
      setPiece(found);
      setPhase(reducedMotion() ? "shown" : "playing");
    } catch (error) {
      // The box still waits on the server.
      setPhase("sealed");
      setNote(supportError(error));
    } finally {
      busy.current = false;
      void refresh();
    }
  };

  const wearIt = useMutation({
    mutationFn: (got: LookPiece) => saveSupport({ look: wear(me.look ?? DEFAULT_LOOK, got) }, me),
    onSettled: refresh,
  });

  // Nothing is lost by closing in the middle: the piece is theirs already.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);
  useEffect(() => {
    if (phase === "sealed" || phase === "shown") dialog.current?.querySelector<HTMLElement>("[data-main]")?.focus();
  }, [phase]);

  const Reveal = style === "wardrobe" ? Wardrobe : Pack;
  const shown = phase === "shown" && piece !== null;
  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal
      aria-label={t("Daily box")}
      data-escape-layer
      className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-6 overflow-hidden bg-ink/95 px-6 motion-safe:animate-[fade-in_200ms_ease-out]"
    >
      <div data-tauri-drag-region className="absolute inset-x-0 top-0 z-10 h-14" />
      <button
        type="button"
        aria-label={t("Close")}
        onClick={onClose}
        className="absolute top-5 right-5 z-20 rounded-lg p-2 text-mist transition-colors hover:bg-white/10 hover:text-paper"
      >
        <X animateOnHover className="size-5" />
      </button>

      <div className="flex h-16 flex-col items-center justify-end text-center" aria-live="polite">
        {shown ? (
          <div className="motion-safe:animate-[rise-in_250ms_ease-out]">
            <p className="text-2xl font-bold tracking-tight text-paper">{t(piece.label)}</p>
            <p className="mt-0.5 text-[0.8125rem] text-mist">
              {t(SLOT_LABEL[piece.slot])}
              {piece.rarity && <span style={{ color: RARITY[piece.rarity].color }}> · {t(RARITY[piece.rarity].label)}</span>}
            </p>
          </div>
        ) : (
          phase !== "playing" && <p className="text-2xl font-bold tracking-tight text-paper">{t("Daily box")}</p>
        )}
      </div>

      <Reveal {...{ me, preview, name, avatarUrl, phase, piece, passing }} onDone={() => setPhase("shown")} />

      <div className="flex h-28 flex-col items-center gap-3">
        {shown ? (
          <>
            <div className="flex gap-2">
              <Button
                data-main
                variant={wearIt.isSuccess ? "secondary" : "primary"}
                disabled={wearIt.isPending || wearIt.isSuccess}
                onClick={() => wearIt.mutate(piece)}
              >
                {wearIt.isSuccess ? t("You wear it") : t("Wear it")}
              </Button>
              {boxes > 0 && <Button onClick={() => void open()}>{t("Next box ({count})", { count: boxes })}</Button>}
              <Button variant="ghost" onClick={onClose}>
                {t("Done")}
              </Button>
            </div>
            {wearIt.error && (
              <p role="alert" className="text-xs text-live">
                {supportError(wearIt.error)}
              </p>
            )}
          </>
        ) : (
          phase !== "playing" && (
            <>
              <Button data-main variant="primary" disabled={phase === "asking" || boxes === 0} onClick={() => void open()}>
                {t("Open")}
              </Button>
              {note ? (
                <p role="alert" className="max-w-sm text-center text-xs text-mist">
                  {note}
                </p>
              ) : (
                <Chances />
              )}
            </>
          )
        )}
      </div>
    </div>,
    document.body,
  );
}

/** The person's own card tries on one piece after another, slower and slower, and keeps the last one. */
function Wardrobe({ me, preview, name, avatarUrl, phase, piece, passing, onDone }: RevealProps) {
  const [step, setStep] = useState(0);
  const look = me.look ?? DEFAULT_LOOK;
  const playing = phase === "playing" && piece !== null;
  useEffect(() => {
    if (!playing) return setStep(0);
    // The last changes take the longest.
    const wait = step < passing.length ? 55 + 330 * (step / passing.length) ** 3 : 420;
    const timer = setTimeout(() => (step < passing.length ? setStep(step + 1) : onDone()), wait);
    return () => clearTimeout(timer);
  }, [playing, step, passing, onDone]);
  const on = playing ? (passing[step] ?? piece) : phase === "shown" ? piece : null;
  const landed = phase === "shown" || (playing && step === passing.length);
  return (
    <div className="relative grid h-[400px] place-items-center">
      <div
        className={cn(
          "transition-transform duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]",
          landed ? "scale-105" : phase === "asking" && "scale-[0.98]",
        )}
      >
        <CardPreview supporter={{ ...preview, look: on ? wear(look, on) : look }} name={name} avatarUrl={avatarUrl} scale={1} />
      </div>
      {playing && on && (
        <p
          className="absolute bottom-0 text-sm font-semibold"
          style={{ color: landed && on.rarity ? RARITY[on.rarity].color : "var(--color-fog)" }}
        >
          {t(on.label)}
        </p>
      )}
    </div>
  );
}

type PackAct = "closed" | "tear" | "rise" | "turn" | "in";
/** How long each act lasts before the next one. */
const PACK: readonly [PackAct, number][] = [
  ["tear", 620],
  ["rise", 760],
  ["turn", 1150],
  ["in", 0],
];
const EDGE = Array.from({ length: 12 }, (_, i) => `L${i * 20 + 10} 6L${i * 20 + 20} 0`).join("");
const BOTTOM = Array.from({ length: 12 }, (_, i) => `L${240 - i * 20 - 10} 324L${240 - i * 20 - 20} 330`).join("");

/** A sealed pack in the person's colours: the top tears off, a tile slides out with the colour of its rarity and turns over. */
function Pack({ me, preview, name, avatarUrl, phase, piece, onDone }: RevealProps) {
  const [step, setStep] = useState(0);
  const playing = phase === "playing" && piece !== null;
  useEffect(() => {
    if (!playing) return setStep(0);
    const [act, ms] = PACK[step]!;
    if (act === "in") return onDone();
    const timer = setTimeout(() => setStep(step + 1), ms);
    return () => clearTimeout(timer);
  }, [playing, step, onDone]);
  const act: PackAct = phase === "shown" ? "in" : playing ? PACK[step]![0] : "closed";
  const look = me.look ?? DEFAULT_LOOK;
  const { a, b } = PALETTES[look.palette];
  const color = piece?.rarity ? RARITY[piece.rarity].color : a;
  const heart = useMemo(() => heartUrl(1, look.palette, false), [look.palette]);
  const out = act === "rise" || act === "turn" || act === "in";
  const face: CSSProperties = { backfaceVisibility: "hidden" };
  return (
    <div className="relative h-[400px] w-[480px] max-w-full" style={{ perspective: 1200 }}>
      <div
        className={cn(
          "absolute top-9 left-1/2 h-[330px] w-[240px] -translate-x-1/2 transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)]",
          phase === "asking" && "scale-[0.97]",
          out && "translate-y-[260px] opacity-0",
        )}
      >
        <svg viewBox="0 0 240 330" className="absolute inset-0 size-full overflow-visible" aria-hidden>
          <path d={`M0 44H240V330${BOTTOM}Z`} fill="#171b20" />
          <path d="M0 44H92L0 164Z" fill={a} />
          <path d="M240 330H148L240 210Z" fill={b} />
          <path d="M0 176L103 44H121L0 199Z" fill={a} opacity=".45" />
          <path d="M240 198L137 330H119L240 175Z" fill={b} opacity=".45" />
          <path d="M0 306H240" stroke="#000" strokeOpacity=".35" strokeWidth="2" />
          <image href={heart} x="65" y="132" width="110" height="110" />
          <path d="M0 44H240" stroke={color} strokeWidth="3" opacity={act === "tear" ? 1 : 0} />
        </svg>
        <svg
          viewBox="0 0 240 44"
          className={cn(
            "absolute inset-x-0 top-0 origin-bottom-left overflow-visible transition-[transform,opacity] duration-[620ms] ease-[cubic-bezier(0.16,1,0.3,1)]",
            act !== "closed" && "translate-x-[190px] -translate-y-[46px] rotate-[24deg] opacity-0",
          )}
          aria-hidden
        >
          <path d={`M0 44V0${EDGE}V44Z`} fill="#20262c" />
          <path d="M0 24H240" stroke="#000" strokeOpacity=".35" strokeWidth="2" />
          <path d="M0 43H240" stroke="#8b939c" strokeWidth="1.5" strokeDasharray="5 5" />
        </svg>
      </div>

      <div
        className={cn(
          "absolute top-1/2 left-1/2 h-[250px] w-[190px] transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] [transform-style:preserve-3d]",
          !out && "opacity-0",
        )}
        style={{
          transform: `translate(-50%, ${out ? "-50%" : "-15%"}) scale(${act === "in" ? 1.35 : out ? 1 : 0.9}) rotateY(${act === "turn" || act === "in" ? 180 : 0}deg)`,
          opacity: act === "in" ? 0 : undefined,
        }}
      >
        <div className="absolute inset-0 grid place-items-center rounded-2xl" style={{ ...face, background: color }}>
          <span className="absolute inset-2 rounded-xl bg-graphite" />
          <img src={heartUrl(0, look.palette, true)} alt="" className="relative size-20" />
        </div>
        <div
          className="absolute inset-0 flex flex-col rounded-2xl p-2"
          style={{ ...face, background: color, transform: "rotateY(180deg)" }}
        >
          <div className="grid flex-1 place-items-center overflow-hidden rounded-xl bg-graphite">
            {piece && (
              <span className={cn("grid place-items-center", piece.slot === "background" ? "size-full" : "h-16 w-24 scale-[1.7]")}>
                <Sample slot={piece.slot} id={piece.id.slice(piece.slot.length + 1)} look={look} name={name} />
              </span>
            )}
          </div>
          <p className="pt-2 pb-0.5 text-center text-sm font-bold text-ink">{piece && t(piece.label)}</p>
        </div>
      </div>

      {act === "in" && piece && (
        <div className="absolute inset-0 grid place-items-center motion-safe:animate-[rise-in_350ms_ease-out]">
          <CardPreview supporter={{ ...preview, look: wear(look, piece) }} name={name} avatarUrl={avatarUrl} scale={1} />
        </div>
      )}
    </div>
  );
}

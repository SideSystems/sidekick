import { useEffect, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
import { VolumeX } from "lucide-react";
import { X } from "@/components/animate-ui/icons/x";
import { CaseVolume } from "@/features/rewards/CaseControls";
import { setSoundsMuted, soundsMuted } from "@/features/rewards/caseSounds";
import { useSession } from "@/features/auth/session";
import { t } from "@/i18n";
import { call } from "@/lib/ipc";
import { ART, LOOPS } from "./art";
import { BoxStage } from "./BoxStage";
import { rememberBoxes } from "./boxTime";
import { RARITY, SLOT_LABEL } from "./LookEditor";
import { DEFAULT_LOOK, LOOKS, wear, type LookPiece, type Rarity } from "./looks";
import { saveSupport, supportError, type MySupport } from "./mySupport";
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

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Loads the pictures of the piece, so that the motion never waits for one. Not longer than half a second. */
function preload(piece: LookPiece): Promise<unknown> {
  const id = piece.id.slice(piece.slot.length + 1);
  const still = piece.slot === "background" && LOOPS[id] ? [`/looks/${LOOPS[id]}.webp`] : [];
  const drawn = (ART[id] ?? []).filter((part) => part.startsWith(piece.slot)).map((part) => `/looks/${id}-${part}.svg`);
  const urls = [...still, ...drawn];
  const loads = urls.map((src) =>
    Object.assign(new Image(), { src })
      .decode()
      .catch(() => undefined),
  );
  return Promise.race([Promise.all(loads), new Promise((done) => setTimeout(done, 500))]);
}

export type BoxPhase = "sealed" | "asking" | "playing" | "shown";

/** Opens the daily boxes over the whole window. The server has drawn the piece before anything moves. */
export function BoxOpening(props: {
  me: MySupport;
  preview: Supporter;
  name: string;
  avatarUrl: string | null;
  onClose(): void;
}): ReactElement {
  const { me, preview, name, avatarUrl, onClose } = props;
  const client = useQueryClient();
  const user = useSession((s) => s.user?.id);
  const [phase, setPhase] = useState<BoxPhase>("sealed");
  const [piece, setPiece] = useState<LookPiece | null>(null);
  const [boxes, setBoxes] = useState(me.boxes);
  const [muted, setMuted] = useState(soundsMuted);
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
      if (user !== undefined) rememberBoxes(user, { boxes: got.boxes, minutesToday: me.minutesToday, supports: true });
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
      await preload(found);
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

  const shown = phase === "shown" && piece !== null;
  return createPortal(
    <div
      ref={dialog}
      role="dialog"
      aria-modal
      aria-label={t("Daily box")}
      data-escape-layer
      className="fixed inset-0 z-[90] flex flex-col items-center justify-center gap-3 overflow-hidden bg-ink px-6 motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      <BoxStage {...{ me, preview, name, avatarUrl, phase, piece, muted }} onDone={() => setPhase("shown")}>
        {shown && (
          <>
            {piece.rarity && (
              <p
                className="text-xs font-bold tracking-[0.32em] uppercase motion-safe:animate-[rise-in_400ms_var(--ease-out-quick)]"
                style={{ color: RARITY[piece.rarity].color, marginRight: "-0.32em" }}
              >
                {t(RARITY[piece.rarity].label)}
              </p>
            )}
            <p className="mt-1 text-4xl font-bold tracking-tight text-paper [animation-delay:70ms] [animation-fill-mode:backwards] motion-safe:animate-[rise-in_450ms_var(--ease-out-quick)]">
              {t(piece.label)}
            </p>
            <p className="mt-0.5 text-[0.8125rem] text-mist [animation-delay:140ms] [animation-fill-mode:backwards] motion-safe:animate-[rise-in_450ms_var(--ease-out-quick)]">
              {t(SLOT_LABEL[piece.slot])}
            </p>
          </>
        )}
        {phase === "sealed" && <p className="text-3xl font-bold tracking-tight text-paper">{t("Daily box")}</p>}
      </BoxStage>
      <div data-tauri-drag-region className="absolute inset-x-0 top-0 z-10 h-14" />
      <div className="absolute top-5 right-5 z-20 flex items-center gap-1">
        <CaseVolume muted={muted} onUnmute={() => setMuted(false)} />
        <button
          type="button"
          onClick={() => {
            setSoundsMuted(!muted);
            setMuted(!muted);
          }}
          aria-label={muted ? t("Unmute sounds") : t("Mute sounds")}
          title={muted ? t("Sounds off") : t("Sounds on")}
          className="rounded-lg p-2 text-mist transition-colors hover:bg-white/10 hover:text-paper"
        >
          {muted ? <VolumeX className="size-5" /> : <Volume2 animateOnHover animateOnTap className="size-5" />}
        </button>
        <button
          type="button"
          aria-label={t("Close")}
          onClick={onClose}
          className="rounded-lg p-2 text-mist transition-colors hover:bg-white/10 hover:text-paper"
        >
          <X animateOnHover className="size-5" />
        </button>
      </div>

      <div className="relative z-10 flex h-24 flex-col items-center gap-3">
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
              <Button variant="ghost" className="text-paper" onClick={onClose}>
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
          (phase === "sealed" || note) && (
            <>
              <Button data-main variant="primary" disabled={boxes === 0} onClick={() => void open()}>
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

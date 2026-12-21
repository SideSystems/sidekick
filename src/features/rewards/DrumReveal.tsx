import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { VolumeX } from "lucide-react";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
import { X } from "@/components/animate-ui/icons/x";
import { cn } from "@/lib/cn";
import { nameFromCard, type RewardWinner } from "@/kick/unofficial/gamification";
import { closeReveal } from "./revealStore";
import { rarityColor } from "./rarity";
import { setSoundsMuted, soundsMuted } from "./caseSounds";
import { CaseControls } from "./CaseControls";
import { CaseDrum } from "./caseDrum";
import { formatBonus, useRewardReveal } from "./revealStore";
import { formatChance, OddsStrip, openKickRewards, WINNER_AT, type ReelItem } from "./CaseOpening";
import { t } from "@/i18n";

type Stage = "idle" | "spinning" | "revealed";

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

const FILLER = ["common", "common", "common", "uncommon", "uncommon", "rare", "common", "epic", "uncommon", "common"];

/**
 * The daily case on the 3D drum (Settings → Daily case → 3D drum): full screen, over black. Enter or the button opens it; the prize
 * comes out of the drum, and its rarity, name and drop chance are shown above it, with the way to the collection below. Esc closes it,
 * except while it spins.
 */
export default function DrumReveal({
  phase,
  message,
  winner,
  odds,
  reel,
  blind,
  title,
  redeemable,
  type,
}: {
  /** A game code (GTA VI, …): redeemed on kick.com. */
  redeemable: boolean;
  phase: "claiming" | "ready" | "error";
  message?: string;
  winner: RewardWinner | null;
  odds: { rarity: string; chance: number }[];
  reel: ReelItem[] | null;
  /** No reel to spin (a box Kick names no prizes for): `reel` is the prize alone, revealed without a spin. */
  blind: boolean;
  /** An event box's name; null for the daily case. */
  title: string | null;
  type: string | undefined;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const drumRef = useRef<CaseDrum | null>(null);
  const [stage, setStage] = useState<Stage>("idle");
  const [muted, setMuted] = useState(soundsMuted);
  const bonus = useRewardReveal((s) => (s.phase === "ready" ? s.bonusMinutes : null));
  const duplicate = bonus !== null;
  // An event prize (GTA VI, …) is a picture, not a collectible card.
  const prize = title !== null && winner !== null && !winner.cardUrl;
  const [, navigate] = useLocation();

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const drum = new CaseDrum(host);
    drumRef.current = drum;
    return () => {
      drumRef.current = null;
      drum.dispose();
    };
  }, []);

  // The drum turns with stand-ins while the claim runs, then gets the real cards with the prize in its place.
  useEffect(() => {
    const drum = drumRef.current;
    if (!drum) return;
    if (reel) drum.setReel(reel, blind ? 0 : WINNER_AT);
    else
      drum.setReel(
        Array.from({ length: WINNER_AT + 8 }, (_, i) => ({
          rarity: FILLER[i % FILLER.length] ?? "common",
          image: null,
        })),
        WINNER_AT,
      );
    setStage("idle");
  }, [reel]);

  const open = () => {
    const drum = drumRef.current;
    if (!drum || !winner || !reel || stage !== "idle") return;
    setStage("spinning");
    const chance = odds.find((o) => o.rarity.toLowerCase() === winner.rarity.toLowerCase())?.chance;
    const label = {
      rarity: winner.rarity,
      title: winner.watchMinutes
        ? formatBonus(winner.watchMinutes)
        : prize
          ? reel[blind ? 0 : WINNER_AT]?.name || `${winner.rarity} ${t("reward")}`
          : nameFromCard(winner.cardUrl) || `${winner.rarity} ${type ?? "collectible"}`,
      box: title ?? "Daily case",
      chance: chance === undefined ? null : formatChance(chance),
      serial: `#${winner.id
        .replace(/[^0-9a-z]/gi, "")
        .slice(0, 6)
        .toUpperCase()}`,
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      drum.showPrize(label);
      setStage("revealed");
      return;
    }
    void (blind ? drum.unveil(label) : drum.spin(label)).then(() => setStage("revealed"));
  };

  const closable = stage !== "spinning";
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      if (event.key === "Escape" && closable) {
        event.preventDefault();
        event.stopPropagation();
        closeReveal();
      } else if (stage === "revealed" && ARROWS[event.key]) {
        // The arrows turn the prize.
        event.preventDefault();
        event.stopPropagation();
        const [dx, dy] = ARROWS[event.key] ?? [0, 0];
        drumRef.current?.nudge(dx, dy);
      } else if (
        (event.key === "Enter" || event.key === " ") &&
        stage === "idle" &&
        !(target instanceof HTMLButtonElement && target.dataset.drumControl)
      ) {
        event.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const color = winner ? rarityColor(winner.rarity) : "var(--color-signal)";
  const name = winner ? nameFromCard(winner.cardUrl) : "";
  const chance = winner ? odds.find((o) => o.rarity.toLowerCase() === winner.rarity.toLowerCase())?.chance : undefined;
  const ROUND =
    "grid size-12 place-items-center rounded-full bg-black/40 text-mist backdrop-blur-md transition-colors hover:bg-white/15 hover:text-paper";

  return (
    <div
      role="dialog"
      aria-modal
      aria-label={t("Daily reward")}
      className="fixed inset-0 z-[90] overflow-hidden bg-black/80 backdrop-blur-[6px] motion-safe:animate-[fade-in_250ms_ease-out]"
    >
      <div ref={hostRef} className="absolute inset-0" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(95%_95%_at_50%_50%,transparent_58%,rgb(0_0_0/0.7))]"
      />
      {/* Frameless window: keep the top bar area draggable over the 3D drum canvas. */}
      <div data-tauri-drag-region className="absolute inset-x-0 top-0 z-10 h-14" />

      <div className="absolute top-6 right-6 z-20 flex items-center gap-2">
        {stage !== "spinning" && <CaseControls animation="drum" muted={muted} onUnmute={() => setMuted(false)} />}
        <button
          type="button"
          data-drum-control="1"
          onClick={() => {
            setSoundsMuted(!muted);
            setMuted(!muted);
          }}
          aria-label={muted ? t("Unmute sounds") : t("Mute sounds")}
          title={muted ? t("Sounds off") : t("Sounds on")}
          className={ROUND}
        >
          {muted ? <VolumeX className="size-5" /> : <Volume2 animateOnHover animateOnTap className="size-5" />}
        </button>
        {closable && (
          <button type="button" data-drum-control="1" onClick={closeReveal} aria-label={t("Close")} className={ROUND}>
            <X animateOnHover animateOnTap className="size-5" />
          </button>
        )}
      </div>

      {/* Above the drum: the title before the spin, the prize after it. */}
      <div className="pointer-events-none absolute inset-x-0 top-[6vh] z-10 flex flex-col items-center text-center [text-shadow:0_4px_30px_rgb(0_0_0/0.8)]">
        {stage === "revealed" && winner ? (
          <div className="flex flex-col items-center gap-1 motion-safe:animate-[rise-in_500ms_ease-out_200ms_both]">
            <span className="text-sm font-black tracking-[0.34em] uppercase" style={{ color, textShadow: `0 0 18px ${color}` }}>
              {duplicate
                ? t("Already in your collection")
                : prize
                  ? `${winner.rarity} ${t("reward")}`
                  : name
                    ? `${winner.rarity} ${type ?? "collectible"}`
                    : t("New collectible")}
            </span>
            {/* Most cards have no name in Kick's data (it is drawn on the card), so the rarity and kind become the title. */}
            <span className="font-display text-5xl font-black tracking-[-0.03em] text-paper capitalize">
              {prize ? title : name || `${winner.rarity} ${type ?? "collectible"}`}
            </span>
            <span className="mt-1 text-base text-mist">
              {winner.watchMinutes
                ? t("{time} of watch time toward your level", { time: formatBonus(winner.watchMinutes) })
                : duplicate
                  ? t("You already had this card: {time} of watch time toward your level", { time: formatBonus(bonus ?? 0) })
                  : prize
                    ? t("Won from the event box")
                    : t("Added to your collection")}
              {chance !== undefined && t(" · {v1} drop chance", { v1: formatChance(chance) })}
            </span>
          </div>
        ) : stage === "idle" ? (
          <div className="flex flex-col items-center gap-1 motion-safe:animate-[rise-in_400ms_ease-out_both]">
            <span className="text-sm font-black tracking-[0.3em] text-signal uppercase">{title ? t("Event box") : t("Daily reward")}</span>
            <span className="font-display text-5xl font-black tracking-[-0.03em] text-paper">{title ?? t("Daily Case")}</span>
          </div>
        ) : null}
      </div>

      <div className="absolute inset-x-0 bottom-[5vh] z-10 flex flex-col items-center gap-5">
        {phase === "error" ? (
          <>
            <p className="max-w-md text-center text-lg text-mist">{message}</p>
            <button
              type="button"
              onClick={closeReveal}
              className={cn("h-12 rounded-2xl px-8 text-base font-semibold", KEY_BASE, KEY_NEUTRAL)}
            >
              {t("Close")}
            </button>
          </>
        ) : stage === "idle" ? (
          <>
            <div className="text-base [&_.text-2xs]:text-sm">
              <OddsStrip odds={odds} />
            </div>
            <button
              type="button"
              onClick={open}
              disabled={!winner || !reel}
              className={cn(
                "h-14 min-w-64 rounded-2xl px-10 text-base font-black tracking-[0.16em] uppercase transition-[transform,background-color] duration-150 active:scale-[0.97]",
                winner && reel
                  ? "bg-signal text-signal-ink shadow-[0_16px_40px_-10px_color-mix(in_srgb,var(--color-signal)_75%,transparent)] hover:scale-105"
                  : "bg-raised text-fog",
              )}
            >
              {winner && reel ? t("Open case") : t("Claiming…")}
            </button>
          </>
        ) : stage === "revealed" ? (
          <div className="flex flex-col items-center gap-3 motion-safe:animate-[rise-in_400ms_ease-out_500ms_both]">
            <p className="text-sm text-fog">{t("Drag the card, or use the arrow keys, to turn it")}</p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  closeReveal();
                  if (redeemable) openKickRewards();
                  else navigate("/collectibles");
                }}
                className={cn("h-14 rounded-2xl px-7 text-base font-semibold", KEY_BASE, KEY_NEUTRAL)}
              >
                {redeemable ? t("Redeem on kick.com") : t("View collection")}
              </button>
              <button
                type="button"
                autoFocus
                onClick={closeReveal}
                className="h-14 rounded-2xl bg-signal px-10 text-base font-black text-signal-ink shadow-[0_16px_40px_-10px_color-mix(in_srgb,var(--color-signal)_75%,transparent)] transition-transform hover:scale-105"
              >
                {t("Nice!")}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

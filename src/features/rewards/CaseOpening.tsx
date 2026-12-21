import { KEY_BASE, KEY_NEUTRAL, KEY_PRIMARY } from "@/components/buttonStyles";
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { VolumeX } from "lucide-react";
import { Volume2 } from "@/components/animate-ui/icons/volume-2";
import { X } from "@/components/animate-ui/icons/x";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { openExternal } from "@/lib/open";
import {
  getCollectibles,
  getEventRewards,
  nameFromCard,
  rewardKindLabel,
  thumb,
  type Collectible,
  type RewardWinner,
} from "@/kick/unofficial/gamification";
import { closeReveal, formatBonus, replayReveal, useRewardReveal } from "./revealStore";
import { rarityColor } from "./rarity";
import { playReveal, playTick, playUnlock, setSoundsMuted, soundsMuted } from "./caseSounds";
import { useSettings } from "@/features/settings/settings";
import { CaseControls } from "./CaseControls";
import { t } from "@/i18n";

// three.js is large: the 3D drum loads only when a case is opened with it.
const DrumReveal = lazy(() => import("./DrumReveal"));

/** Waiting to unlock, the reel spinning, the prize shown. */
type Stage = "idle" | "spinning" | "revealed";

const ITEM_W = 138;
const ITEM_GAP = 8;
const STEP = ITEM_W + ITEM_GAP;
const REEL_LENGTH = 56;
export const WINNER_AT = 48;
const SPIN_MS = 6500;
const LAND_PAUSE_MS = 650;
/** A box with no reel: how long the sealed card shakes before it opens. */
const BLIND_REVEAL_MS = 1100;

export interface ReelItem {
  key: string;
  rarity: string;
  image: string | null;
  /** An event prize is a bare picture: the drum draws it as a card with its kind and name. */
  kind?: string;
  name?: string;
}

/** kick.com/drops/rewards, signed in: a won game code is redeemed there (platform and region on kick.com's own dialog). */
export function openKickRewards(): void {
  void call("open_kick_rewards").catch(() => openExternal("https://kick.com/drops/rewards"));
}

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Fast start, a long slow crawl at the end — the case-opening feel. */
function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 4.2);
}

function pickRarity(odds: { rarity: string; chance: number }[]): string {
  let roll = Math.random();
  for (const o of odds) {
    roll -= o.chance;
    if (roll <= 0) return o.rarity;
  }
  return odds[0]?.rarity ?? "common";
}

type PoolCard = Pick<Collectible, "id" | "rarity" | "thumbUrl"> & { kind?: string; name?: string };
type Labels = Map<string, { kind: string; name: string }>;

/** A prize as a reel card, with its kind and name when known (event prizes, from kick.com/drops/rewards). */
function poolCard(c: RewardWinner, labels: Labels): PoolCard {
  return { id: c.id, rarity: c.rarity, thumbUrl: thumb(c.cardUrl) ?? c.thumbnailUrl, ...labels.get(c.id) };
}

/** The box's own cards (Kick's `roulette`) when the claim gave them, else every collectible (daily case only: an event box without them is revealed with no reel). */
function reelPool(boxCards: RewardWinner[], collectibles: Collectible[], isEvent: boolean, labels: Labels): PoolCard[] {
  if (boxCards.length === 0) return isEvent ? [] : collectibles;
  const cards = boxCards.map((c) => poolCard(c, labels));
  if (isEvent) return cards;
  // The daily case's roulette comes without card pictures (only the bare emote): take the cards from the collectibles by id, else
  // spin over all collectibles.
  const byId = new Map(collectibles.map((c) => [c.id, c.thumbUrl]));
  const filled = cards.map((c) => ({ ...c, thumbUrl: byId.get(c.id) ?? c.thumbUrl ?? null })).filter((c) => c.thumbUrl);
  return filled.length > 0 ? filled : collectibles;
}

/** Filler drawn from the real collectibles by Kick's odds, with the prize at WINNER_AT. */
export function buildReel(
  pool: PoolCard[],
  odds: { rarity: string; chance: number }[],
  winner: RewardWinner,
  strict = false,
  labels: Labels = new Map(),
): ReelItem[] {
  const byRarity = new Map<string, PoolCard[]>();
  for (const c of pool) {
    const list = byRarity.get(c.rarity.toLowerCase()) ?? [];
    list.push(c);
    byRarity.set(c.rarity.toLowerCase(), list);
  }
  const allOdds = odds.length > 0 ? odds : [{ rarity: "common", chance: 1 }];
  // strict (an event box with only some prizes known): draw only the rarities there are prizes for, their odds scaled up to 1.
  const known = strict ? allOdds.filter((o) => byRarity.has(o.rarity.toLowerCase())) : [];
  const knownTotal = known.reduce((sum, o) => sum + o.chance, 0);
  const fallbackOdds = knownTotal > 0 ? known.map((o) => ({ rarity: o.rarity, chance: o.chance / knownTotal })) : allOdds;
  return Array.from({ length: REEL_LENGTH }, (_, i) => {
    if (i === WINNER_AT)
      return {
        key: `w-${winner.id}`,
        rarity: winner.rarity,
        image: thumb(winner.cardUrl) ?? winner.thumbnailUrl,
        ...labels.get(winner.id),
      };
    const rarity = pickRarity(fallbackOdds);
    // strict with no prizes known at all: a blank of the drawn rarity rather than a daily card.
    const choices = byRarity.get(rarity.toLowerCase()) ?? (strict ? [] : pool);
    const pick = choices[Math.floor(Math.random() * choices.length)];
    return {
      key: `${i}-${pick?.id ?? rarity}`,
      rarity: pick?.rarity ?? rarity,
      image: pick?.thumbUrl ?? null,
      kind: pick?.kind,
      name: pick?.name,
    };
  });
}

/**
 * The daily reward as a case opening: a reel of collectibles (drawn by Kick's
 * odds) spins past a marker, ticking, slows down and stops on what you won;
 * then the card, with a chime that grows with the rarity.
 */
export function RewardReveal() {
  const state = useRewardReveal();
  const [stage, setStage] = useState<Stage>("idle");
  const [muted, setMuted] = useState(soundsMuted);
  const winner = state.phase === "ready" ? state.winner : null;
  const odds = state.phase === "ready" || state.phase === "claiming" ? state.odds : [];
  const open = state.phase !== "closed";
  const title = state.phase === "ready" || state.phase === "claiming" ? state.title : null;
  const boxCards = state.phase === "ready" ? state.pool : [];
  // The 3D drum, unless the simple reel was chosen (Settings → Daily case) for a slower computer.
  const drum = useSettings((s) => s.caseAnimation) === "drum";

  // Dev only: replay the opening from devtools without claiming.
  useEffect(() => {
    if (import.meta.env.DEV) Object.assign(window, { __rewardReveal: { replayReveal, closeReveal } });
  }, []);

  const collectibles = useQuery({ queryKey: ["collectibles"], queryFn: getCollectibles, staleTime: 5 * 60_000, enabled: open }).data;
  // An event box's prizes won so far (kick.com/drops/rewards): their names and kinds for the cards.
  const needsWon = open && title !== null;
  const wonQuery = useQuery({ queryKey: ["event-rewards"], queryFn: getEventRewards, staleTime: 60_000, enabled: needsWon });
  const won = wonQuery.data;
  // Settled either way: a failed fetch still gets a reel, without names.
  const wonSettled = wonQuery.data !== undefined || wonQuery.isError;
  const labels = useMemo<Labels>(
    () => new Map((won ?? []).map((r) => [r.rewardId, { kind: rewardKindLabel(r.type), name: r.name }])),
    [won],
  );
  // A game code (GTA VI, …) is redeemed on kick.com: the reveal points there.
  const redeemable = winner !== null && won?.find((r) => r.rewardId === winner.id)?.type === "redeemable_code";

  useEffect(() => {
    if (state.phase === "claiming" || state.phase === "closed") setStage("idle");
  }, [state.phase]);

  // An event box whose claim came without Kick's `roulette` (Weekly, Christmas, …): no prize list to spin past, the prize is
  // revealed on its own.
  const blind = winner !== null && title !== null && boxCards.length === 0;
  const reel = useMemo(
    () =>
      !winner
        ? null
        : blind
          ? buildReel([], odds, winner, true, labels).slice(WINNER_AT, WINNER_AT + 1)
          : buildReel(reelPool(boxCards, collectibles ?? [], title !== null, labels), odds, winner, title !== null, labels),
    // A new reel per prize; the pool arriving later doesn't reshuffle a spin.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [winner, blind, title !== null ? wonSettled : collectibles !== undefined],
  );

  // Warm the images so the reel doesn't spin past blanks.
  useEffect(() => {
    for (const item of reel ?? []) if (item.image) new Image().src = item.image;
  }, [reel]);

  const spin = () => {
    if (!winner || stage !== "idle") return;
    if (reducedMotion()) {
      setStage("revealed");
      playReveal(winner.rarity);
      return;
    }
    playUnlock();
    setStage("spinning");
    if (blind)
      window.setTimeout(() => {
        playReveal(winner.rarity);
        setStage("revealed");
      }, BLIND_REVEAL_MS);
  };

  const closable = state.phase === "error" || stage !== "spinning";
  useEffect(() => {
    if (!open || drum) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // Typing behind the overlay (the chat box) must not open the case.
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select"))) return;
      if (event.key === "Escape" && closable) closeReveal();
      if ((event.key === "Enter" || event.key === " ") && stage === "idle" && winner) {
        event.preventDefault();
        spin();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!open) return null;
  if (drum)
    return createPortal(
      <Suspense fallback={<div data-tauri-drag-region className="fixed inset-0 z-[90] bg-black/80 backdrop-blur-[6px]" />}>
        <DrumReveal
          phase={state.phase === "error" ? "error" : state.phase === "ready" ? "ready" : "claiming"}
          message={state.phase === "error" ? state.message : undefined}
          winner={winner}
          odds={odds}
          reel={reel}
          blind={blind}
          title={title}
          redeemable={redeemable}
          type={winner ? collectibles?.find((c) => c.id === winner.id)?.type : undefined}
        />
      </Suspense>,
      document.body,
    );
  const color = winner ? rarityColor(winner.rarity) : "var(--color-signal)";

  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={t("Daily reward")}
      onPointerDown={(e) => e.target === e.currentTarget && closable && closeReveal()}
      className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-black/85 backdrop-blur-[6px] motion-safe:animate-[fade-in_200ms_ease-out]"
    >
      {/* Frameless window: keep the top bar area draggable over the overlay without closing the case on drag. */}
      <div data-tauri-drag-region className="absolute inset-x-0 top-0 z-10 h-14" />
      <div className="absolute top-5 right-5 z-20 flex items-center gap-1">
        {stage !== "spinning" && (
          <div className="mr-1 flex items-center gap-2">
            <CaseControls animation="simple" muted={muted} onUnmute={() => setMuted(false)} />
          </div>
        )}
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
        {closable && (
          <button
            type="button"
            onClick={closeReveal}
            aria-label={t("Close")}
            className="rounded-lg p-2 text-mist transition-colors hover:bg-white/10 hover:text-paper"
          >
            <X animateOnHover animateOnTap className="size-5" />
          </button>
        )}
      </div>

      {state.phase === "error" ? (
        <div className="flex max-w-sm flex-col items-center gap-4 text-center motion-safe:animate-[rise-in_250ms_ease-out]">
          <p className="text-sm text-mist">{state.message}</p>
          <button
            type="button"
            onClick={closeReveal}
            className={`h-9 rounded-lg px-5 text-[0.8125rem] font-semibold ${KEY_BASE} ${KEY_NEUTRAL}`}
          >
            {t("Close")}
          </button>
        </div>
      ) : stage === "revealed" && winner ? (
        <div className="relative flex h-[560px] w-[440px] items-center justify-center">
          <Burst color={color} big={/legendary|mythic/i.test(winner.rarity)} />
          <Revealed
            winner={winner}
            color={color}
            odds={odds}
            type={collectibles?.find((c) => c.id === winner.id)?.type}
            box={title}
            redeemable={redeemable}
          />
        </div>
      ) : (
        <div className="flex w-full flex-col items-center gap-7">
          <div className="text-center">
            <p className="text-[0.6875rem] font-bold tracking-[0.24em] text-signal uppercase">
              {title ? t("Event box") : t("Daily reward")}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-paper">{title ?? t("Daily Case")}</h2>
          </div>
          {blind ? (
            <SealedCard opening={stage === "spinning"} />
          ) : (
            <Reel
              items={reel}
              spinning={stage === "spinning"}
              onLanded={() => {
                if (!winner) return;
                playReveal(winner.rarity);
                window.setTimeout(() => setStage("revealed"), LAND_PAUSE_MS);
              }}
            />
          )}
          <OddsStrip odds={odds} />
          <button
            type="button"
            onClick={spin}
            disabled={!winner || stage !== "idle"}
            className={cn(
              "h-11 min-w-[220px] rounded-xl px-8 text-sm font-extrabold tracking-[0.08em] uppercase transition-[background-color,opacity,scale] duration-150 active:scale-[0.97]",
              winner && stage === "idle"
                ? "bg-signal text-signal-ink shadow-[0_0_30px_color-mix(in_srgb,var(--color-signal)_35%,transparent)] hover:bg-signal-hover"
                : "bg-raised text-fog",
            )}
          >
            {!winner ? t("Claiming…") : stage === "spinning" ? t("Opening…") : t("Open case")}
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}

/** A box with no reel: one card face down, shaking and glowing brighter while it opens. */
function SealedCard({ opening }: { opening: boolean }) {
  return (
    <div className="relative grid h-[200px] place-items-center">
      <div
        aria-hidden
        className={cn(
          "absolute size-40 rounded-full bg-signal blur-3xl transition-opacity duration-1000 motion-safe:animate-[glow-breathe_2.6s_ease-in-out_infinite]",
          opening ? "opacity-70" : "opacity-25",
        )}
      />
      <div
        className={cn(
          "relative grid aspect-[2356/3126] w-[140px] place-items-center rounded-2xl border-2 border-signal/60 bg-raised transition-transform duration-1000",
          opening
            ? "scale-110 motion-safe:animate-[sealed-shake_180ms_linear_infinite]"
            : "motion-safe:animate-[sealed-bob_3s_ease-in-out_infinite]",
        )}
      >
        <span className="font-display text-5xl font-black text-signal">?</span>
      </div>
    </div>
  );
}

/** The strip of items and the marker. Animated outside React; ticks as each item crosses the marker. */
function Reel({ items, spinning, onLanded }: { items: ReelItem[] | null; spinning: boolean; onLanded(): void }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [landed, setLanded] = useState(false);
  const landedRef = useRef(onLanded);
  landedRef.current = onLanded;

  useEffect(() => {
    setLanded(false);
    if (!spinning || !items) return;
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!viewport || !track) return;
    const width = viewport.clientWidth;
    // Stop somewhere inside the prize, not dead centre — like the real thing.
    const jitter = (Math.random() - 0.5) * (ITEM_W - 24);
    const target = WINNER_AT * STEP + ITEM_W / 2 - width / 2 + jitter;
    const start = performance.now();
    let lastIndex = -1;
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / SPIN_MS);
      const offset = target * easeOut(t);
      track.style.transform = `translate3d(${-offset}px, 0, 0)`;
      const index = Math.floor((offset + width / 2) / STEP);
      if (index !== lastIndex) {
        if (lastIndex !== -1) playTick(1 - t);
        lastIndex = index;
      }
      if (t < 1) frame = requestAnimationFrame(step);
      else {
        setLanded(true);
        landedRef.current();
      }
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [spinning, items]);

  return (
    <div className="relative w-[min(940px,94vw)]">
      <div
        ref={viewportRef}
        className="relative h-[200px] overflow-hidden rounded-2xl border border-seam-strong bg-ink/80 [mask-image:linear-gradient(90deg,transparent,black_12%,black_88%,transparent)]"
      >
        <div
          ref={trackRef}
          className="absolute top-1/2 left-0 flex -translate-y-1/2 gap-2 px-0 will-change-transform"
          style={{ gap: ITEM_GAP }}
        >
          {(items ?? placeholderItems()).map((item, i) => (
            <ReelTile key={item.key} item={item} highlight={landed && i === WINNER_AT} />
          ))}
        </div>
      </div>
      {/* The marker. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-y-[-10px] left-1/2 w-[3px] -translate-x-1/2 rounded-full bg-amber shadow-[0_0_14px_var(--color-amber)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-3 left-1/2 size-0 -translate-x-1/2 border-x-[9px] border-t-[11px] border-x-transparent border-t-amber"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-3 left-1/2 size-0 -translate-x-1/2 border-x-[9px] border-b-[11px] border-x-transparent border-b-amber"
      />
    </div>
  );
}

function placeholderItems(): ReelItem[] {
  return Array.from({ length: 10 }, (_, i) => ({
    key: `p${i}`,
    rarity: ["common", "uncommon", "rare", "common", "epic"][i % 5] ?? "common",
    image: null,
  }));
}

function ReelTile({ item, highlight }: { item: ReelItem; highlight: boolean }) {
  const color = rarityColor(item.rarity);
  return (
    <div
      className={cn(
        "relative flex h-[176px] shrink-0 flex-col overflow-hidden rounded-xl bg-graphite transition-[scale,box-shadow] duration-300",
        highlight && "z-10 scale-[1.06]",
      )}
      style={{
        width: ITEM_W,
        backgroundImage: `radial-gradient(120% 70% at 50% 100%, color-mix(in srgb, ${color} 34%, transparent), transparent 70%)`,
        boxShadow: highlight
          ? `0 0 0 2px ${color}, 0 0 28px color-mix(in srgb, ${color} 60%, transparent)`
          : `inset 0 0 0 1px rgb(255 255 255 / 0.04)`,
      }}
    >
      <div className="flex flex-1 items-center justify-center p-2.5 pb-1">
        {item.image ? (
          <img src={item.image} alt="" draggable={false} className="h-full max-h-[150px] w-auto rounded-md object-contain" />
        ) : (
          <div className="h-[140px] w-[100px] rounded-md bg-raised/60" />
        )}
      </div>
      <div className="h-1.5 w-full" style={{ background: color }} />
    </div>
  );
}

/** The odds under the reel, coloured per rarity. */
export function OddsStrip({ odds }: { odds: { rarity: string; chance: number }[] }) {
  if (odds.length === 0) return <div className="h-5" />;
  return (
    <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-2xs text-fog tabular">
      {odds.map((o) => (
        <span key={o.rarity} className="inline-flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: rarityColor(o.rarity) }} />
          <span className="capitalize">{o.rarity}</span>
          <span className="text-mist">{formatChance(o.chance)}</span>
        </span>
      ))}
    </div>
  );
}

function Revealed({
  winner,
  color,
  odds,
  type,
  box,
  redeemable,
}: {
  /** A game code: redeemed on kick.com. */
  redeemable: boolean;
  winner: RewardWinner;
  color: string;
  odds: { rarity: string; chance: number }[];
  type: string | undefined;
  /** The event box's name; null for the daily case. */
  box: string | null;
}) {
  const [, navigate] = useLocation();
  const src = thumb(winner.cardUrl) ?? winner.thumbnailUrl;
  // An event prize (GTA VI, …) is a picture, not a collectible card.
  const prize = box !== null && !winner.cardUrl;
  const name = nameFromCard(winner.cardUrl);
  const chance = odds.find((o) => o.rarity.toLowerCase() === winner.rarity.toLowerCase())?.chance;
  const bonus = useRewardReveal((s) => (s.phase === "ready" ? s.bonusMinutes : null));
  const duplicate = bonus !== null;

  return (
    <div className="relative flex flex-col items-center [perspective:900px]">
      <div className="relative motion-safe:animate-[card-rise_750ms_cubic-bezier(0.2,0.9,0.25,1)_both]">
        <div
          aria-hidden
          className="absolute -inset-6 rounded-[28px] blur-2xl motion-safe:animate-[glow-breathe_2.6s_ease-in-out_infinite]"
          style={{ background: color, opacity: 0.55 }}
        />
        {src ? (
          <img
            src={src}
            alt={name || t("Collectible card")}
            draggable={false}
            className={cn("relative aspect-[2356/3126] w-[210px] rounded-2xl", prize ? "bg-raised object-contain p-4" : "object-cover")}
            style={{ boxShadow: `0 0 0 2px ${color}, 0 20px 60px rgb(0 0 0 / 0.6)` }}
          />
        ) : (
          <div className="relative aspect-[2356/3126] w-[210px] rounded-2xl bg-raised" style={{ boxShadow: `0 0 0 2px ${color}` }} />
        )}
      </div>

      <div className="mt-7 flex flex-col items-center gap-1 text-center motion-safe:animate-[rise-in_400ms_ease-out_450ms_both]">
        <span className="text-xl font-extrabold tracking-[0.14em] uppercase" style={{ color }}>
          {winner.rarity} {prize ? t("reward") : (type ?? t("collectible"))}
        </span>
        {(prize ? box : name) && <span className="text-base font-semibold text-paper">{prize ? box : name}</span>}
        <span className="text-xs text-fog">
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

      <div className="mt-5 flex gap-2 motion-safe:animate-[rise-in_400ms_ease-out_650ms_both]">
        <button
          type="button"
          onClick={() => {
            closeReveal();
            if (redeemable) openKickRewards();
            else navigate("/collectibles");
          }}
          className={`h-9 rounded-lg px-4 text-[0.8125rem] font-medium ${KEY_BASE} ${KEY_NEUTRAL}`}
        >
          {redeemable ? t("Redeem on kick.com") : t("View collection")}
        </button>
        <button type="button" onClick={closeReveal} className={`h-9 rounded-lg px-5 text-[0.8125rem] font-bold ${KEY_BASE} ${KEY_PRIMARY}`}>
          {t("Nice!")}
        </button>
      </div>
    </div>
  );
}

export function formatChance(chance: number): string {
  const pct = chance * 100;
  if (pct >= 10) return `${Math.round(pct)}%`;
  if (pct >= 0.1) return `${pct.toFixed(1)}%`;
  return `${pct.toFixed(pct >= 0.01 ? 2 : 3)}%`;
}

/** Flash, spinning rays and sparks in the rarity's colour. */
function Burst({ color, big }: { color: string; big: boolean }) {
  const sparks = useMemo(() => {
    const count = big ? 28 : 18;
    return Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.35;
      const distance = 140 + Math.random() * (big ? 160 : 110);
      return {
        dx: `${Math.cos(angle) * distance}px`,
        dy: `${Math.sin(angle) * distance - 40}px`,
        size: 4 + Math.random() * 6,
        delay: Math.random() * 120,
        white: i % 3 === 0,
      };
    });
  }, [big]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
      <div
        className="absolute size-[600px] motion-safe:animate-[rays-in_500ms_ease-out_both,rays-spin_18s_linear_infinite]"
        style={{
          background: `repeating-conic-gradient(from 0deg, color-mix(in srgb, ${color} 50%, transparent) 0deg 7deg, transparent 7deg 22deg)`,
          maskImage: "radial-gradient(circle, black 12%, transparent 62%)",
          WebkitMaskImage: "radial-gradient(circle, black 12%, transparent 62%)",
        }}
      />
      <div className="absolute size-[260px] -translate-y-10 rounded-full blur-3xl" style={{ background: color, opacity: 0.35 }} />
      <div
        className="absolute size-[220px] -translate-y-10 rounded-full bg-white motion-safe:animate-[reveal-flash_600ms_ease-out_both]"
        style={{ opacity: 0 }}
      />
      {sparks.map((s, i) => (
        <span
          key={i}
          className="absolute -translate-y-10 rounded-full motion-safe:animate-[spark_900ms_cubic-bezier(0.15,0.7,0.3,1)_both]"
          style={
            {
              width: s.size,
              height: s.size,
              background: s.white ? "#fff" : color,
              boxShadow: `0 0 10px ${color}`,
              animationDelay: `${s.delay}ms`,
              "--dx": s.dx,
              "--dy": s.dy,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}

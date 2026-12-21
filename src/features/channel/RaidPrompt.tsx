import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { create } from "zustand";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { useNow } from "@/components/useNow";
import type { RaidTarget } from "@/kick/types";
import { formatViewers } from "@/lib/format";
import { t } from "@/i18n";

/** How long the offer stands before the app follows the raid on its own (kick.com waits 8 to 18 s). */
export const RAID_MOVE_MS = 10_000;

interface RaidOffer {
  /** The channel that raided out. */
  from: string;
  target: RaidTarget;
  startedAt: number;
  movesAt: number;
}

const useRaidOffer = create<{ offer: RaidOffer | null }>(() => ({ offer: null }));

const dismiss = () => useRaidOffer.setState({ offer: null });

/** The streamer of `from` raided `target`: offer to follow. Every socket on that chat reports it, so a repeat is ignored. */
export function offerRaid(from: string, target: RaidTarget): void {
  const current = useRaidOffer.getState().offer;
  if (target.slug.toLowerCase() === from.toLowerCase()) return;
  if (current && current.from === from && current.target.slug === target.slug) return;
  const now = Date.now();
  useRaidOffer.setState({ offer: { from, target, startedAt: now, movesAt: now + RAID_MOVE_MS } });
}

/**
 * Kick's raid dialog: the channel the streamer sent everyone to, a countdown, and the choice to go now or stay. Only on the raiding
 * channel's page; leaving it drops the offer. Shown over the fullscreen player too.
 */
export function RaidPrompt() {
  const offer = useRaidOffer((s) => s.offer);
  const [location, navigate] = useLocation();
  const onPage = offer !== null && location.toLowerCase() === `/c/${offer.from.toLowerCase()}`;
  const [host, setHost] = useState<Element | null>(() => document.fullscreenElement);

  useEffect(() => {
    if (offer && !onPage) dismiss();
  }, [offer, onPage]);

  useEffect(() => {
    const onChange = () => setHost(document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    if (!offer || !onPage) return;
    const go = setTimeout(() => {
      dismiss();
      navigate(`/c/${offer.target.slug}`);
    }, offer.movesAt - Date.now());
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      dismiss();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      clearTimeout(go);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [offer, onPage, navigate]);

  if (!offer || !onPage) return null;
  const go = () => {
    dismiss();
    navigate(`/c/${offer.target.slug}`);
  };
  return createPortal(<Dialog offer={offer} onGo={go} />, host ?? document.body);
}

function Dialog({ offer, onGo }: { offer: RaidOffer; onGo: () => void }) {
  const now = useNow();
  const { target } = offer;
  const left = Math.max(0, offer.movesAt - now);
  const progress = (left / (offer.movesAt - offer.startedAt)) * 100;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="raid-title"
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ink/70 backdrop-blur-sm motion-safe:animate-[fade-in_180ms_var(--ease-out-quick)]"
    >
      <div className="flex w-[420px] max-w-[92vw] flex-col gap-4 overflow-hidden rounded-2xl border border-seam-strong bg-graphite p-5 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_200ms_var(--ease-out-quick)]">
        <div className="flex flex-col gap-1">
          <h2 id="raid-title" className="text-lg font-semibold tracking-tight text-paper">
            {t("Raid")}
          </h2>
          <p className="text-[0.8125rem] text-mist">{t("{username} is raiding another channel", { username: offer.from })}</p>
        </div>

        {target.thumbnail && <img src={target.thumbnail} alt="" className="aspect-video w-full rounded-xl bg-raised object-cover" />}

        <div className="flex items-center gap-3">
          <Avatar src={target.avatar} name={target.username} size={40} live />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-semibold text-paper">{target.username}</span>
            {target.category && <span className="truncate text-xs text-fog">{target.category}</span>}
          </div>
          {target.viewers > 0 && <span className="shrink-0 text-xs text-mist">{formatViewers(target.viewers)}</span>}
        </div>

        <div className="h-1 overflow-hidden rounded-full bg-raised">
          <div className="h-full bg-signal transition-[width] duration-1000 ease-linear" style={{ width: `${progress}%` }} />
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-fog">{t("Moving in {v1} s", { v1: Math.ceil(left / 1000) })}</span>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={dismiss}>
              {t("Stay here")}
            </Button>
            <Button variant="primary" className="px-5" onClick={onGo} autoFocus>
              {t("Go now")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

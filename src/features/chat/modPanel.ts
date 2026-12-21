import { create } from "zustand";
import type { ChatPrediction } from "@/kick/types";
import { getPrediction } from "@/kick/unofficial/prediction";
import { logInfo } from "@/lib/logger";
import { useLiveChat } from "./liveChat";
import { showModFeedback } from "./modFeedback";
import { openPointsPanel } from "./pointsPanel";

/** Asks the moderator tools panel (the shield in the chat header) to open on a form: what `/poll` and `/prediction` do. */
export type ModPanelView = "poll" | "prediction";

export const useModPanelRequest = create<{ view: ModPanelView | null; seq: number }>(() => ({ view: null, seq: 0 }));

export function openModPanel(view: ModPanelView): void {
  useModPanelRequest.setState((s) => ({ view, seq: s.seq + 1 }));
}

/** A prediction that still needs its outcome: betting open or closed, but no winner picked and nobody refunded. */
export function isUnresolved(prediction: ChatPrediction | null | undefined): prediction is ChatPrediction {
  return prediction != null && (prediction.state === "ACTIVE" || prediction.state === "LOCKED");
}

/** The open channel's prediction that still needs settling, or null. */
export function unresolvedPrediction(slug: string): ChatPrediction | null {
  const live = useLiveChat.getState();
  const prediction = live.slug === slug ? (live.buffer?.getSnapshot().prediction ?? null) : null;
  return isUnresolved(prediction) ? prediction : null;
}

/**
 * The prediction that needs settling right now, asked of Kick itself: the chat only knows what it was told when it joined and what the
 * realtime feed sent since, and a missed event must not let a second prediction be started. A found one is also put into the chat, so the
 * points panel shows it. Falls back to what the chat knows when Kick cannot be asked.
 */
export async function runningPrediction(slug: string): Promise<ChatPrediction | null> {
  const known = unresolvedPrediction(slug);
  const latest = await getPrediction(slug);
  logInfo(
    `prediction: Kick's latest is ${latest ? `${latest.state} (${latest.id})` : "none"}, the chat knows ${known ? `${known.state} (${known.id})` : "none"}`,
  );
  if (!isUnresolved(latest)) return known;
  const live = useLiveChat.getState();
  if (live.slug === slug && !known) live.buffer?.setPrediction(latest);
  return latest;
}

/**
 * `/prediction` and the menu entry. A new prediction can't start before the old one is settled, so while one is unresolved the points
 * panel opens on it (it has the moderator's controls: close betting, pick the winner, refund); only without one the start form opens.
 */
export async function openPredictionTools(slug: string): Promise<void> {
  if (!(await runningPrediction(slug))) return openModPanel("prediction");
  openPointsPanel("prediction");
  showModFeedback("error", "A prediction is still running. Pick its winner or cancel it before starting a new one.");
}

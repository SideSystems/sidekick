/** Time with SideKick towards the daily box. The server adds the minutes up; the app only says "still here", never what is watched. */
import { useEffect, useState } from "react";
import { create } from "zustand";
import { z } from "zod";
import { useSession } from "@/features/auth/session";
import { useSettings } from "@/features/settings/settings";
import { toKickError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { useSupportersStore } from "./supporters";

const TICK_MS = 30_000;
const BEAT_MS = 5 * 60_000;
/** A longer gap between two ticks means the computer slept. Hidden windows tick once a minute at worst. */
const SLEPT_MS = 3 * 60_000;
/** After "you do not support SideKick any more". */
const REFUSED_MS = 60 * 60_000;
/** After a full day. Not simply until midnight: the server's day can end a moment later than this computer's. */
const FULL_MS = 60 * 60_000;
const DAY_MS = 86_400_000;
export const BOX_MINUTES = 60;

/** Shared by the app's windows, so that only one of them beats. */
const KEY = "supporter-box";
const BoxStateSchema = z.object({
  user: z.number(),
  /** The next beat is not due before this. */
  next: z.number(),
  minutesToday: z.number(),
  boxes: z.number(),
  /** The server said so. The public list does not name somebody who hides their heart. */
  supports: z.boolean().default(false),
});
type BoxState = z.infer<typeof BoxStateSchema>;

export function readBoxState(user: number): BoxState | null {
  try {
    const state = BoxStateSchema.parse(JSON.parse(localStorage.getItem(KEY) ?? "null"));
    return state.user === user ? state : null;
  } catch {
    return null;
  }
}

/** What this window last heard; the saved state also knows what another window heard. */
export const useWaitingBoxes = create<{ boxes: number; supports: boolean }>(() => ({ boxes: 0, supports: false }));

function write(state: BoxState): void {
  useWaitingBoxes.setState({ boxes: state.boxes, supports: state.supports });
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Without storage every window beats; the server still counts the time once.
  }
}

/** What the server said apart from a beat: the settings were opened, or a box was. */
export function rememberBoxes(user: number, said: { boxes: number; minutesToday: number; supports: boolean }): void {
  const { boxes, minutesToday, supports } = said;
  const known = readBoxState(user);
  // Somebody who supports again does not wait out the rest after a refusal.
  write({ user, next: known?.supports === supports ? known.next : 0, boxes, minutesToday, supports });
}

/** Only supporters earn boxes, so nobody else's app sends anything. */
export function earnsBoxes(user: number): boolean {
  const listed = useSupportersStore.getState().byKickId.get(user);
  return (listed !== undefined && !listed.past) || (readBoxState(user)?.supports ?? false);
}

/**
 * The minutes to show now. The app beats only every five minutes and adds the minutes since then itself, while something plays here.
 * `known` is what the server said when it was last asked for everything. The last minute waits for the server, which gives the box.
 */
export function shownMinutes(state: BoxState | null, known: number, now: number, active: boolean): number {
  if (!state || now > state.next + 2 * TICK_MS) return known;
  const last = state.next - BEAT_MS;
  // It rests: the box is earned, or the support has ended.
  if (now < last) return Math.max(known, state.minutesToday);
  const midnight = now - (now % DAY_MS);
  const base = last >= midnight ? state.minutesToday : 0;
  if (!active || base >= BOX_MINUTES) return base;
  const since = Math.floor((Math.min(now, state.next) - Math.max(last, midnight)) / 60_000);
  return Math.min(BOX_MINUTES - 1, base + since);
}

/** Whether the signed-in person earns boxes, and how many wait to be opened. */
export function useMyBoxes(): { earns: boolean; waiting: number } {
  const user = useSession((s) => s.user?.id);
  // These say when to look again.
  useWaitingBoxes();
  useSupportersStore((s) => s.json);
  if (user === undefined) return { earns: false, waiting: 0 };
  return { earns: earnsBoxes(user), waiting: readBoxState(user)?.boxes ?? 0 };
}

interface Tick {
  user: number;
  active: boolean;
  now: number;
}

/** Decides at each tick whether to beat. `beat(start)`: `start` claims no time before it. */
export function createBoxClock(beat: (start: boolean) => Promise<{ minutesToday: number; boxes: number }>) {
  let lastTick = 0;
  let fresh = true;
  return {
    async tick({ user, active, now }: Tick): Promise<void> {
      if (!active || Math.abs(now - lastTick) > SLEPT_MS) fresh = true;
      lastTick = now;
      if (!active) return;
      const known = readBoxState(user);
      // A clock set back must not stop the beats for long.
      if (known && now < known.next && known.next - now <= DAY_MS) return;
      const state = known ?? { user, next: 0, minutesToday: 0, boxes: 0, supports: true };
      // Before the answer, so that no other window sends the same.
      write({ ...state, next: now + BEAT_MS });
      try {
        const { minutesToday, boxes } = await beat(fresh);
        fresh = false;
        const tomorrow = now - (now % DAY_MS) + DAY_MS;
        write({
          user,
          minutesToday,
          boxes,
          supports: true,
          next: minutesToday >= BOX_MINUTES ? Math.min(tomorrow, now + FULL_MS) : now + BEAT_MS,
        });
      } catch (error) {
        if (toKickError(error).status === 403) write({ ...state, supports: false, next: now + REFUSED_MS });
      }
    },
  };
}

type Kind = "player" | "chat";
/** What is on in this window: a playing player counts in the background too, a chat only where it can be seen. */
const running = new Map<symbol, Kind>();
const clock = createBoxClock((start) => call("supporters_beat", { start }));
let timer: ReturnType<typeof setInterval> | undefined;

const isActive = () => [...running.values()].some((kind) => kind === "player" || !document.hidden);

/** The minutes today, going up while the settings are open. Sends nothing. */
export function useShownMinutes(known: number): number {
  const user = useSession((s) => s.user?.id);
  const counting = useSettings((s) => s.countBoxTime);
  const [minutes, setMinutes] = useState(known);
  // Storage and what plays are no React state, so a timer reads them.
  useEffect(() => {
    const read = () => setMinutes(user === undefined ? known : shownMinutes(readBoxState(user), known, Date.now(), counting && isActive()));
    read();
    const id = setInterval(read, 5_000);
    return () => clearInterval(id);
  }, [user, known, counting]);
  return minutes;
}

function tick(): void {
  const user = useSession.getState().user?.id;
  if (user === undefined || !useSettings.getState().countBoxTime || !earnsBoxes(user)) return;
  const active = isActive();
  void clock.tick({ user, active, now: Date.now() });
}

/** Counts towards a supporter's daily box while `active`, unless they turned that off. */
export function useBoxTime(active: boolean, kind: Kind): void {
  useEffect(() => {
    if (!active) return;
    const key = Symbol(kind);
    running.set(key, kind);
    timer ??= setInterval(tick, TICK_MS);
    return () => void running.delete(key);
  }, [active, kind]);
}

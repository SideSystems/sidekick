/** Time with SideKick towards the daily box. The server adds the minutes up; the app only says "still here", never what is watched. */
import { useEffect } from "react";
import { create } from "zustand";
import { z } from "zod";
import { useSession } from "@/features/auth/session";
import { useSettings } from "@/features/settings/settings";
import { toKickError } from "@/kick/errors";
import { call } from "@/lib/ipc";

const TICK_MS = 30_000;
const BEAT_MS = 5 * 60_000;
/** A longer gap between two ticks means the computer slept. Hidden windows tick once a minute at worst. */
const SLEPT_MS = 3 * 60_000;
/** After "you do not support SideKick any more". */
const REFUSED_MS = 60 * 60_000;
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

/** Boxes waiting to be opened, for the dot in the settings. */
export const useWaitingBoxes = create<{ boxes: number }>(() => ({ boxes: 0 }));

function write(state: BoxState): void {
  useWaitingBoxes.setState({ boxes: state.boxes });
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Without storage every window beats; the server still counts the time once.
  }
}

/** What the server said apart from a beat: the settings were opened, or a box was. */
export function rememberBoxes(user: number, { boxes, minutesToday }: { boxes: number; minutesToday: number }): void {
  write({ user, next: readBoxState(user)?.next ?? 0, boxes, minutesToday });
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
      const state = known ?? { user, next: 0, minutesToday: 0, boxes: 0 };
      // Before the answer, so that no other window sends the same.
      write({ ...state, next: now + BEAT_MS });
      try {
        const { minutesToday, boxes } = await beat(fresh);
        fresh = false;
        const tomorrow = now - (now % DAY_MS) + DAY_MS;
        write({ user, minutesToday, boxes, next: minutesToday >= BOX_MINUTES ? tomorrow : now + BEAT_MS });
      } catch (error) {
        if (toKickError(error).status === 403) write({ ...state, next: now + REFUSED_MS });
      }
    },
  };
}

type Kind = "player" | "chat";
/** What is on in this window: a playing player counts in the background too, a chat only where it can be seen. */
const running = new Map<symbol, Kind>();
const clock = createBoxClock((start) => call("supporters_beat", { start }));
let timer: ReturnType<typeof setInterval> | undefined;

function tick(): void {
  const user = useSession.getState().user?.id;
  if (user === undefined || !useSettings.getState().countBoxTime) return;
  const active = [...running.values()].some((kind) => kind === "player" || !document.hidden);
  void clock.tick({ user, active, now: Date.now() });
}

/** Counts towards the daily box while `active`, if the person turned that on. */
export function useBoxTime(active: boolean, kind: Kind): void {
  useEffect(() => {
    if (!active) return;
    const key = Symbol(kind);
    running.set(key, kind);
    timer ??= setInterval(tick, TICK_MS);
    return () => void running.delete(key);
  }, [active, kind]);
}

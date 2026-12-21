import { useEffect, useState } from "react";

/**
 * How long a channel must stay open before its secondary data (videos, clips, boards, goals, points…) is asked. Flicking through
 * channels quickly then costs only the essential channel + chat requests instead of hitting Kick's sliding-window 429.
 */
export const SETTLE_MS = 3_500;

/**
 * False until `key` has stayed the same for `ms`, and again at once when it changes. Gate requests with it that are worth making
 * only once the user stays; what is already cached still shows meanwhile.
 */
export function useSettled(key: string | number | undefined, ms = SETTLE_MS): boolean {
  const [settled, setSettled] = useState<{ key: typeof key } | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setSettled({ key }), ms);
    return () => clearTimeout(timer);
  }, [key, ms]);
  return settled !== null && settled.key === key;
}

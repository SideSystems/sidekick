import type { ReactElement } from "react";
import { useSession } from "@/features/auth/session";
import { tn } from "@/i18n";
import { readBoxState, useWaitingBoxes } from "./boxTime";

/** A quiet dot while a daily box waits. */
export function BoxDot(): ReactElement | null {
  const user = useSession((s) => s.user?.id);
  // The store changes when this window hears of a box; the saved state also knows what another window heard.
  useWaitingBoxes((s) => s.boxes);
  const count = user === undefined ? 0 : (readBoxState(user)?.boxes ?? 0);
  if (count === 0) return null;
  return <span role="status" aria-label={tn(count, "{count} box waits", "{count} boxes wait")} className="size-2 rounded-full bg-signal" />;
}

import type { ReactElement } from "react";
import { tn } from "@/i18n";
import { useMyBoxes } from "./boxTime";

/** A quiet dot while a daily box waits. */
export function BoxDot(): ReactElement | null {
  const { waiting } = useMyBoxes();
  if (waiting === 0) return null;
  return (
    <span role="status" aria-label={tn(waiting, "{count} box waits", "{count} boxes wait")} className="size-2 rounded-full bg-signal" />
  );
}

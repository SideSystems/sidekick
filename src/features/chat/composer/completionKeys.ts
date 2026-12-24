import type { Settings } from "@/features/settings/settings";
import { completionCount, type Completion } from "./completion";

export type CompletionKeySettings = Pick<Settings, "suggestionKeys" | "enterSelectsSuggestion">;

/** What a key does to the open list of suggestions. */
export type CompletionKeyAction = { kind: "move"; index: number } | { kind: "accept" } | { kind: "close" };

/**
 * What a key does while suggestions are open; null when the list has no say over it. Tab cycles and Enter picks (arrows left alone
 * for the message history), or arrows move and Tab picks, as the setting says.
 */
export function completionKey(
  { key, shiftKey }: { key: string; shiftKey: boolean },
  completion: Completion | null,
  settings: CompletionKeySettings,
): CompletionKeyAction | null {
  const count = completion ? completionCount(completion) : 0;
  if (!completion || count === 0) return null;
  const tabCycles = settings.suggestionKeys === "tab";
  let step = 0;
  if (tabCycles) {
    if (key === "Tab") step = shiftKey ? -1 : 1;
  } else if (key === "ArrowDown") step = 1;
  else if (key === "ArrowUp") step = -1;
  if (step !== 0) return { kind: "move", index: (completion.index + step + count) % count };
  // The usual values are offered while a command is being typed: Enter sends it, unless one was chosen with Tab or the arrows.
  const enterPicks = completion.target.kind !== "value" || completion.engaged === true;
  const picks = tabCycles
    ? key === "Enter" && !shiftKey && enterPicks
    : key === "Tab" || (key === "Enter" && enterPicks && settings.enterSelectsSuggestion);
  if (picks) return { kind: "accept" };
  return key === "Escape" ? { kind: "close" } : null;
}

/**
 * Whether Tab belongs to the open list and not to the command's arguments: a list of people or values that has been used or is being
 * narrowed by what is typed (`argument`) takes the highlighted one, which moves on as well.
 */
export function listOwnsTab(
  completion: Completion | null,
  argument: string,
  { suggestionKeys }: Pick<CompletionKeySettings, "suggestionKeys">,
): boolean {
  if (!completion || completionCount(completion) === 0) return false;
  return suggestionKeys === "tab" || completion.target.kind === "user" || completion.engaged === true || argument !== "";
}

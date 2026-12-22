import { createContext, useContext } from "react";
import { useSettings, type Settings } from "@/features/settings/settings";

/** The moderation choices of a chat that brings its own (SideChat); null means the app-wide settings. */
export interface ModPrefs {
  quickActions: boolean;
  actionsPlace: Settings["modActionsPlace"];
  shortcuts: boolean;
  quickTimeoutMinutes: number;
  /** Kinds of mod action not shown as notices in the chat. */
  hiddenActions: readonly string[];
}

/** Kinds of mod action (ModActions categories) not shown as notices in the chat. */
export function useHiddenModActions(): readonly string[] {
  const own = useContext(ModPrefsContext);
  const app = useSettings((s) => s.modActionsHidden);
  return own ? own.hiddenActions : app;
}

export const ModPrefsContext = createContext<ModPrefs | null>(null);

/** Pin, timeout, ban and delete icons on a message. */
export function useModQuickActions(): boolean {
  const own = useContext(ModPrefsContext);
  const app = useSettings((s) => s.modQuickActions);
  return own ? own.quickActions : app;
}

/** Where those icons show on a message. */
export function useModActionsPlace(): Settings["modActionsPlace"] {
  const own = useContext(ModPrefsContext);
  const app = useSettings((s) => s.modActionsPlace);
  return own ? own.actionsPlace : app;
}

/** Shift, Ctrl and Ctrl+Shift click on a name. */
export function useModShortcuts(): boolean {
  const own = useContext(ModPrefsContext);
  const app = useSettings((s) => s.modShortcuts);
  return own ? own.shortcuts : app;
}

/** What a click on the timeout icon, Ctrl+click on a name and `/timeout` without a length do. */
export function useQuickTimeoutMinutes(): number {
  const own = useContext(ModPrefsContext);
  const app = useSettings((s) => s.quickTimeoutMinutes);
  return own ? own.quickTimeoutMinutes : app;
}

import { call } from "@/lib/ipc";

/** The log report as text (app version, OS, the newest part of the log). */
export function diagnosticsReport(): Promise<string> {
  return call<string>("diagnostics_report");
}

/** Writes the report into the log folder and shows it in Explorer, ready to attach to a message. */
export function exportDiagnostics(): Promise<string> {
  return call<string>("diagnostics_export");
}

export function openLogFolder(): Promise<void> {
  return call<void>("log_folder_open");
}

export async function copyDiagnostics(): Promise<void> {
  await navigator.clipboard.writeText(await diagnosticsReport());
}

/** What `resetBrowserCache` keeps and loses, shown before the user confirms. */
export const RESET_CACHE_HINT =
  "Clears the browser cache and site data, then restarts SideKick. Your settings and saved accounts are kept. Sound mutes, resume positions and sign-ins in the Blerp and Twitch chat windows are reset.";

/** Restarts the app, which then clears the browser's data before its first window opens. Resolves before the restart. */
export function resetBrowserCache(): Promise<void> {
  return call<void>("reset_webview_cache");
}

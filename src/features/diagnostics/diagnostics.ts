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

/** Clears WebView2's EBWebView cache on restart without touching app settings or saved accounts. */
export function resetBrowserCache(): Promise<void> {
  return call<void>("reset_webview_cache");
}

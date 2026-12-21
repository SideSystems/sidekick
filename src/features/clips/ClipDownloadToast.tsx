import { useEffect } from "react";
import { createPortal } from "react-dom";
import { listen } from "@tauri-apps/api/event";
import { revealInFolder } from "@/lib/open";
import { create } from "zustand";
import { Button } from "@/components/Button";
import { describeError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { t } from "@/i18n";

export type ClipFormat = "ts" | "mp4" | "m4a";

interface ClipSource {
  url: string;
  title: string;
}

type Phase =
  | { kind: "saving"; done: number; total: number; converting: boolean }
  | { kind: "done"; path: string }
  | { kind: "error"; message: string; retry(): void };

const DONE_MS = 10_000;

/** The download in progress or just finished; null while no toast is up. */
const useDownload = create<{ phase: Phase | null }>(() => ({ phase: null }));

const hide = () => useDownload.setState({ phase: null });

/** Downloads a clip into the Downloads folder in the chosen format; the toast shows progress and, at the end, where it went. */
export function startClipDownload(clip: ClipSource, format: ClipFormat): void {
  if (useDownload.getState().phase?.kind === "saving") return;
  useDownload.setState({ phase: { kind: "saving", done: 0, total: 0, converting: false } });
  call<string>("download_clip", { url: clip.url, title: clip.title, format })
    .then((path) => useDownload.setState({ phase: { kind: "done", path } }))
    .catch((error) =>
      useDownload.setState({ phase: { kind: "error", message: describeError(error), retry: () => startClipDownload(clip, format) } }),
    );
}

/** Bottom-centre toast for a clip download: progress first, then where the file went with a way to open the folder. */
export function ClipDownloadToast() {
  const phase = useDownload((s) => s.phase);

  useEffect(() => {
    const unlisten = listen<{ done: number; total: number }>("clip-download-progress", ({ payload }) => {
      useDownload.setState((s) =>
        s.phase?.kind === "saving"
          ? { phase: { kind: "saving", done: payload.done, total: payload.total, converting: payload.done >= payload.total } }
          : s,
      );
    });
    return () => void unlisten.then((off) => off());
  }, []);

  const done = phase?.kind === "done";
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(hide, DONE_MS);
    return () => clearTimeout(timer);
  }, [done]);

  if (!phase) return null;
  const percent = phase.kind === "saving" && phase.total > 0 ? Math.round((phase.done / phase.total) * 100) : 0;

  return createPortal(
    <div
      role="status"
      className="fixed bottom-6 left-1/2 z-[60] flex w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-3 rounded-2xl bg-raised p-4 shadow-2xl ring-1 ring-white/[0.08] motion-safe:animate-[pop-in_150ms_var(--ease-out-quick)]"
    >
      {phase.kind === "saving" && (
        <>
          <div className="flex items-center justify-between text-[0.8125rem] font-medium text-paper">
            <span>{phase.converting ? t("Converting…") : t("Downloading clip…")}</span>
            {phase.total > 0 && <span className="text-mist tabular-nums">{percent}%</span>}
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-signal transition-[width] duration-200" style={{ width: `${percent}%` }} />
          </div>
        </>
      )}
      {phase.kind === "done" && (
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1 text-[0.8125rem] font-medium text-paper">{t("Clip downloaded")}</span>
          <Button
            variant="primary"
            onClick={() => {
              void revealInFolder(phase.path);
              hide();
            }}
          >
            {t("Show in folder")}
          </Button>
          <Button variant="ghost" onClick={hide}>
            {t("Close")}
          </Button>
        </div>
      )}
      {phase.kind === "error" && (
        <div className="flex items-center gap-3">
          <span className="min-w-0 flex-1 text-[0.8125rem] text-paper">
            {t("Download failed:")} {phase.message}
          </span>
          <Button variant="secondary" onClick={phase.retry}>
            {t("Retry")}
          </Button>
          <Button variant="ghost" onClick={hide}>
            {t("Close")}
          </Button>
        </div>
      )}
    </div>,
    document.body,
  );
}

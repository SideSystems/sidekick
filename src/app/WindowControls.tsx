import { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Copy, Minus, Square, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

const BUTTON = "flex h-full w-12 items-center justify-center text-mist transition-colors duration-150 hover:bg-hover hover:text-paper";

/**
 * Minimise, maximise and close for the main window, which has no Windows frame (decorations off in tauri.conf.json).
 * Close goes through the usual close request, so the tray / quit / ask choice still applies.
 */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const win = getCurrentWindow();
    const sync = () => void win.isMaximized().then(setMaximized, () => undefined);
    sync();
    const unlisten = win.onResized(sync);
    return () => void unlisten.then((stop) => stop());
  }, []);

  const win = getCurrentWindow();
  return (
    <div className="-mr-3 ml-1 flex h-full items-stretch">
      <button type="button" aria-label={t("Minimise")} title={t("Minimise")} onClick={() => void win.minimize()} className={BUTTON}>
        <Minus className="size-4" />
      </button>
      <button
        type="button"
        aria-label={maximized ? t("Restore") : t("Maximise")}
        title={maximized ? t("Restore") : t("Maximise")}
        onClick={() => void win.toggleMaximize()}
        className={BUTTON}
      >
        {maximized ? <Copy className="size-3.5 -scale-x-100" /> : <Square className="size-3.5" />}
      </button>
      <button
        type="button"
        aria-label={t("Close")}
        title={t("Close")}
        onClick={() => void win.close()}
        className={cn(BUTTON, "hover:bg-alert hover:text-white")}
      >
        <X className="size-4" />
      </button>
    </div>
  );
}

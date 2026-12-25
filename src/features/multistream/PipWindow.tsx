import { useState } from "react";
import { X } from "lucide-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useSettings } from "@/features/settings/settings";
import type { QualityPreference } from "@/features/player/hlsEngine";
import { MultiPlayer } from "./MultiPlayer";
import { t } from "@/i18n";

/**
 * The whole of a multistream stream window: the stream's player filling a small frameless window above the others, and a bar to drag it
 * by and to send the stream back to its tile. Volume and quality start at the app's and stay this window's own: the multistream's saved
 * state belongs to the main window, and two windows writing it would undo each other.
 */
export function PipWindow({ slug }: { slug: string }) {
  const [sound, setSound] = useState(() => ({ volume: useSettings.getState().volume, muted: false }));
  const [quality, setQuality] = useState<QualityPreference>(() => useSettings.getState().quality);
  return (
    <div data-hole-path className="group/pip relative h-full overflow-hidden bg-black">
      <MultiPlayer
        slug={slug}
        sound={sound}
        onSound={(volume, muted) => setSound({ volume, muted })}
        quality={quality}
        onQuality={setQuality}
        small={false}
        badgeOnHover
      />
      <div
        data-tauri-drag-region
        className="absolute inset-x-0 top-0 flex h-8 items-center gap-2 bg-gradient-to-b from-black/80 to-transparent pr-1 pl-3 opacity-0 transition-opacity duration-150 group-hover/pip:opacity-100"
      >
        <span data-tauri-drag-region className="min-w-0 flex-1 truncate text-xs font-semibold text-paper">
          {slug}
        </span>
        <button
          type="button"
          onClick={() => void getCurrentWindow().close()}
          aria-label={t("Back to the multistream")}
          title={t("Back to the multistream")}
          className="flex size-7 items-center justify-center rounded-md text-mist transition-colors hover:bg-white/10 hover:text-paper"
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

import type { ReactElement } from "react";
import { KEY_BASE, KEY_PRIMARY } from "@/components/buttonStyles";
import { useSession } from "@/features/auth/session";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { BOX_MINUTES, readBoxState } from "./boxTime";
import { useBoxMinutes, useMySupport } from "./mySupport";

/** SideKick's own daily box among Kick's rewards, for supporters. */
export function RewardBox({ onLeave }: { onLeave(): void }): ReactElement {
  const user = useSession((s) => s.user?.id);
  const counting = useSettings((s) => s.countBoxTime);
  const { data: me } = useMySupport();
  const saved = user === undefined ? null : readBoxState(user);
  const minutes = useBoxMinutes(me ?? { boxes: saved?.boxes ?? 0, minutesToday: saved?.minutesToday ?? 0 });
  const boxes = me?.boxes ?? saved?.boxes ?? 0;
  const full = minutes === BOX_MINUTES;
  return (
    <div className="border-t border-seam px-4 pt-3 pb-4 first:border-t-0">
      <p className="text-2xs font-semibold tracking-wide text-fog uppercase">{t("SideKick box")}</p>
      <div className="mt-3 flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate text-[0.8125rem] font-semibold text-paper">{t("Daily box")}</span>
        <span className="shrink-0 text-2xs text-mist tabular">
          {full ? t("Earned today") : t("{v1} / {threshold} min", { v1: minutes, threshold: BOX_MINUTES })}
        </span>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-seam-strong">
        <div className="h-full origin-left rounded-full bg-signal" style={{ transform: `scaleX(${minutes / BOX_MINUTES})` }} />
      </div>
      {!counting ? (
        <p className="mt-1.5 flex items-center justify-between gap-2 text-2xs text-fog">
          {t("Your time isn't being counted.")}
          <button
            type="button"
            onClick={() => updateSettings({ countBoxTime: true })}
            className="font-medium text-mist transition-colors hover:text-paper"
          >
            {t("Turn it on")}
          </button>
        </p>
      ) : (
        !full && <p className="mt-1.5 text-2xs text-fog">{t("Counts while you watch or have a chat open")}</p>
      )}
      {boxes > 0 && (
        <button
          type="button"
          onClick={() => {
            onLeave();
            void import("./BoxOverlay").then((m) => m.openBoxes());
          }}
          className={`mt-3 h-9 w-full rounded-lg text-[0.8125rem] font-bold ${KEY_BASE} ${KEY_PRIMARY}`}
        >
          {t("Open a box ({count})", { count: boxes })}
        </button>
      )}
    </div>
  );
}

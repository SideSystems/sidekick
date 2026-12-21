import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { Section } from "@/features/settings/controls";
import { ReleaseNotes } from "./ReleaseNotes";
import { loadVersionHistory, useVersionHistory } from "./updates";
import { t } from "@/i18n";

function formatDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

/** Every published version, newest first, with what changed in it. */
export function VersionHistory() {
  const [current, setCurrent] = useState<string | null>(null);
  const { items, loading, error } = useVersionHistory();
  useEffect(() => {
    void getVersion().then(setCurrent, () => undefined);
    void loadVersionHistory();
  }, []);

  return (
    <Section title={t("Version history")}>
      {loading && !items && (
        <div className="flex flex-col gap-2" aria-hidden>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-2/3" />
        </div>
      )}
      {error && <p className="text-xs text-alert">{error}</p>}
      {items && items.length === 0 && <p className="text-xs text-fog">{t("No versions are published yet.")}</p>}
      {items && items.length > 0 && (
        <ol className="flex flex-col">
          {items.map((release) => (
            <li key={release.version} className="flex flex-col gap-1.5 border-t border-seam py-3.5 first:border-t-0 first:pt-0">
              <div className="flex items-center gap-2">
                <span className="text-[0.8125rem] font-semibold text-paper">{release.version}</span>
                {release.version === current && (
                  <span
                    className={cn("rounded-[4px] bg-signal/10 px-1.5 py-px text-2xs font-semibold tracking-[0.08em] text-signal uppercase")}
                  >
                    {t("Installed")}
                  </span>
                )}
                <span className="ml-auto text-2xs text-fog">{formatDate(release.date)}</span>
              </div>
              {release.notes.trim() ? (
                <ReleaseNotes notes={release.notes} />
              ) : (
                <p className="text-xs text-fog">{t("No notes for this version.")}</p>
              )}
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}

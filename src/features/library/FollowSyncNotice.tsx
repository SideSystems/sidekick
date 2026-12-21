import { Skeleton } from "@/components/Skeleton";
import { useFollowSync } from "./library";
import { t } from "@/i18n";

function Spinner() {
  return <span className="size-3 shrink-0 animate-spin rounded-full border-[1.5px] border-seam-strong border-t-signal" />;
}

/** In the sidebar while the follows of a freshly signed-in account load: placeholders, then a small status. */
export function FollowSyncRail({ expanded, hasFollows }: { expanded: boolean; hasFollows: boolean }) {
  const loading = useFollowSync((s) => s.loading);
  const loaded = useFollowSync((s) => s.loaded);
  if (!loading) return null;
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      {!hasFollows &&
        [0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-3 px-[3px]">
            <Skeleton className="size-10 shrink-0 rounded-full" />
            {expanded && <Skeleton className="h-3 w-24" />}
          </div>
        ))}
      <div className="flex items-center gap-2 px-[7px] text-2xs whitespace-nowrap text-fog">
        <Spinner />
        {expanded ? (loaded > 0 ? t("Loading your follows · {loaded}", { loaded: loaded }) : t("Loading your follows…")) : null}
      </div>
    </div>
  );
}

/** On the Following page: the same status as a line under the title. */
export function FollowSyncLine() {
  const loading = useFollowSync((s) => s.loading);
  const loaded = useFollowSync((s) => s.loaded);
  if (!loading) return null;
  return (
    <p role="status" aria-live="polite" className="flex items-center gap-2 text-xs text-fog">
      <Spinner />
      {loaded > 0 ? t("Loading your follows from Kick · {loaded} so far", { loaded: loaded }) : t("Loading your follows from Kick…")}
    </p>
  );
}

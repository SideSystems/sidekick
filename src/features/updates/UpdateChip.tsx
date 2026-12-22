import { Download } from "@/components/animate-ui/icons/download";
import { cn } from "@/lib/cn";
import { installUpdate, useUpdates } from "./updates";
import { t } from "@/i18n";

/** Top bar button shown while a newer version is waiting (or being installed). */
export function UpdateChip() {
  const phase = useUpdates((s) => s.phase);
  const info = useUpdates((s) => s.info);
  if ((phase !== "available" && phase !== "installing") || !info) return null;
  const installing = phase === "installing";
  return (
    <button
      type="button"
      disabled={installing}
      onClick={() => void installUpdate()}
      title={
        installing
          ? t("Installing the update, SideKick will restart")
          : info.installable
            ? t("Install version {version} and restart", { version: info.version })
            : t("Download version {version} from the release page", { version: info.version })
      }
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg bg-signal/10 px-2.5 text-xs font-semibold text-signal ring-1 ring-signal/25 transition-colors duration-150",
        installing ? "cursor-default" : "hover:bg-signal/20",
      )}
    >
      {installing ? (
        <span className="size-3 animate-spin rounded-full border-[1.5px] border-signal/30 border-t-signal" />
      ) : (
        <Download animateOnHover animateOnTap className="size-3.5" />
      )}
      <span className="whitespace-nowrap @max-[1280px]/bar:sr-only">
        {installing
          ? t("Updating…")
          : info.installable
            ? t("Update {version}", { version: info.version })
            : t("Download {version}", { version: info.version })}
      </span>
    </button>
  );
}

import { openExternal } from "@/lib/open";
import { ArrowUpRight } from "lucide-react";
import { Popover } from "@/components/Popover";
import { cn } from "@/lib/cn";
import { formatAgo } from "@/lib/format";
import { t } from "@/i18n";
import { STATUS_PAGES, useServiceStatus, type ServiceIssue, type ServicePlatform } from "./serviceStatus";

const NAMES: Record<ServicePlatform, string> = { kick: "Kick", twitch: "Twitch" };

/** Top bar pills shown only while Kick's or Twitch's status page reports trouble; a click drops a card with the incident. */
export function ServiceStatusChips() {
  const issues = useServiceStatus();
  return (["kick", "twitch"] as const).map((platform) => {
    const issue = issues[platform];
    return issue ? <StatusPill key={platform} platform={platform} issue={issue} /> : null;
  });
}

function StatusDot({ outage, className }: { outage: boolean; className?: string }) {
  const color = outage ? "bg-alert" : "bg-amber";
  return (
    <span className={cn("relative flex size-2 shrink-0", className)}>
      <span data-decor-anim className={cn("absolute inset-0 rounded-full opacity-70 motion-safe:animate-ping", color)} />
      <span className={cn("relative size-2 rounded-full", color)} />
    </span>
  );
}

function StatusPill({ platform, issue }: { platform: ServicePlatform; issue: ServiceIssue }) {
  const outage = issue.level === "outage";
  const name = NAMES[platform];
  const state = t(outage ? "outage" : "issues");
  return (
    <Popover
      label={`${name}: ${state}`}
      className="w-80"
      trigger={(open) => (
        <span
          className={cn(
            "flex h-7 items-center gap-2 rounded-full pr-3 pl-2.5 text-xs font-semibold whitespace-nowrap @max-[900px]/bar:pr-2.5 transition-colors duration-150",
            outage
              ? "bg-gradient-to-r from-alert/20 to-alert/[0.06] text-alert hover:from-alert/30"
              : "bg-gradient-to-r from-amber/20 to-amber/[0.06] text-amber hover:from-amber/30",
            open && (outage ? "from-alert/30" : "from-amber/30"),
          )}
        >
          <StatusDot outage={outage} />
          <span className="@max-[900px]/bar:hidden">
            {name} <span className="@max-[1280px]/bar:hidden">{state}</span>
          </span>
        </span>
      )}
    >
      {(close) => (
        <div className="flex flex-col">
          <div className={cn("flex flex-col gap-2 p-4", outage ? "bg-alert/[0.07]" : "bg-amber/[0.07]")}>
            <div className="flex items-center gap-2 text-[0.8125rem] font-semibold text-paper">
              <StatusDot outage={outage} />
              {name}
              <span
                className={cn(
                  "rounded-full px-2 py-px text-2xs font-semibold",
                  outage ? "bg-alert/15 text-alert" : "bg-amber/15 text-amber",
                )}
              >
                {state}
              </span>
              {issue.since !== null && <span className="ml-auto text-2xs font-normal text-fog">{formatAgo(issue.since, Date.now())}</span>}
            </div>
            <p className="text-[0.8125rem] leading-snug text-mist">{issue.message}</p>
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-seam px-4 py-3">
            <p className="text-2xs leading-snug text-fog">
              {t("{platform} reports this itself. Not a SideKick problem.", { platform: name })}
            </p>
            <button
              type="button"
              onClick={() => {
                close();
                void openExternal(STATUS_PAGES[platform]);
              }}
              className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-paper transition-colors duration-150 hover:bg-hover"
            >
              {t("Status page")}
              <ArrowUpRight className="size-3.5" />
            </button>
          </div>
        </div>
      )}
    </Popover>
  );
}

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Gift, X } from "lucide-react";
import { Link } from "wouter";
import { FilterField, SectionTitle } from "@/components/PageKit";
import { useNow } from "@/components/useNow";
import { formatAgo } from "@/lib/format";
import type { DropCampaign } from "@/kick/unofficial/drops";
import { groupDrops, isStarted, matchesDrops, type DropGroup } from "./dropGroups";
import { t, tn } from "@/i18n";

/**
 * Campaigns as a searchable grid of covers, like Browse's categories. A tile opens its campaigns; those the viewer has started are
 * open above the grid. `renderCampaign` draws one, `inGroup` when it stands under its game's heading.
 */
export function DropGrid<C extends DropCampaign>({
  campaigns,
  renderCampaign,
}: {
  campaigns: readonly C[];
  renderCampaign(campaign: C, inGroup: boolean): ReactNode;
}) {
  const [query, setQuery] = useState("");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const started = groupDrops(campaigns.filter(isStarted)).filter((g) => matchesDrops(g, query));
  const groups = groupDrops(campaigns.filter((c) => !isStarted(c)));
  const found = groups.filter((g) => matchesDrops(g, query));
  const games = found.filter((g) => g.category);
  const own = found.filter((g) => !g.category);
  const open = groups.find((g) => g.key === openKey);
  return (
    <div className="flex flex-col gap-6">
      <FilterField value={query} onChange={setQuery} placeholder={t("Find in drops")} />
      {started.length + found.length === 0 && <p className="text-[0.8125rem] text-fog">{t("No drops match your search.")}</p>}
      {started.length > 0 && (
        <section className="flex flex-col gap-4">
          <SectionTitle count={started.reduce((sum, g) => sum + g.campaigns.length, 0)}>{t("In progress")}</SectionTitle>
          {started.flatMap((g) => g.campaigns.map((c) => renderCampaign(c, false)))}
        </section>
      )}
      <TileSection title={t("Games")} groups={games} onOpen={setOpenKey} />
      <TileSection title={t("Streamers' own campaigns")} groups={own} onOpen={setOpenKey} />
      {open && (
        <GroupDialog group={open} onClose={() => setOpenKey(null)}>
          {open.campaigns.map((c) => renderCampaign(c, true))}
        </GroupDialog>
      )}
    </div>
  );
}

function TileSection({ title, groups, onOpen }: { title: string; groups: DropGroup[]; onOpen(key: string): void }) {
  if (groups.length === 0) return null;
  return (
    <section className="flex flex-col gap-4">
      <SectionTitle count={groups.length}>{title}</SectionTitle>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-4 gap-y-6 [[data-bp]_&]:grid-cols-[repeat(auto-fill,minmax(200px,1fr))]">
        {groups.map((group) => (
          <Tile key={group.key} group={group} onOpen={() => onOpen(group.key)} />
        ))}
      </div>
    </section>
  );
}

function Tile({ group, onOpen }: { group: DropGroup; onOpen(): void }) {
  return (
    <button type="button" onClick={onOpen} className="group flex flex-col gap-2 rounded-xl text-left bp-card outline-offset-4">
      <span className="bp-thumb relative block aspect-[3/4] w-full overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05] transition-[translate,box-shadow] duration-150 ease-out-quick group-hover:-translate-y-1 group-hover:shadow-[var(--shadow-glow)]">
        {group.imageUrl ? (
          <img
            src={group.imageUrl}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className={group.category ? "size-full object-cover" : "size-full object-contain p-6"}
          />
        ) : (
          <span className="flex size-full items-center justify-center text-fog">
            <Gift className="size-8" />
          </span>
        )}
        <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-paper tabular">
          <Gift className="size-3 text-signal" />
          {group.campaigns.reduce((sum, c) => sum + c.rewards.length, 0)}
        </span>
      </span>
      <span className="w-full min-w-0 px-0.5">
        <span
          className="block truncate text-[0.8125rem] font-semibold text-paper transition-colors duration-150 bp-title group-hover:text-signal"
          title={group.name}
        >
          {group.name}
        </span>
        <span className="block truncate text-2xs text-fog">
          <Summary group={group} />
        </span>
      </span>
    </button>
  );
}

/** "3 campaigns · Ends in 6 hours", by the campaign that ends first. */
function Summary({ group }: { group: DropGroup }) {
  const now = useNow();
  const ends = Math.min(...group.campaigns.map((c) => (c.endsAt ? Date.parse(c.endsAt) : Infinity)));
  return [
    group.campaigns.length > 1 && tn(group.campaigns.length, "{count} campaign", "{count} campaigns"),
    Number.isFinite(ends) && t(ends > now ? "Ends {v1}" : "Ended {v1}", { v1: formatAgo(ends, now) }),
  ]
    .filter(Boolean)
    .join(" · ");
}

function GroupDialog({ group, onClose, children }: { group: DropGroup; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-label={group.name}
      onClose={onClose}
      // Escape closes only this, not the page behind it.
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="m-auto max-h-[85vh] w-[min(860px,calc(100vw-48px))] overflow-hidden rounded-2xl bg-panel p-0 text-paper shadow-[0_24px_80px_-12px_rgb(0_0_0/0.8)] ring-1 ring-white/[0.08] backdrop:bg-ink/70 backdrop:backdrop-blur-sm motion-safe:animate-[pop-in_180ms_var(--ease-out-quick)]"
    >
      <div className="flex max-h-[85vh] flex-col">
        <header className="flex items-center gap-4 p-5 pb-4">
          {group.imageUrl && (
            <img src={group.imageUrl} alt="" draggable={false} className="h-16 w-12 shrink-0 rounded-lg bg-raised object-contain" />
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-display text-xl font-semibold tracking-[-0.02em]">{group.name}</h2>
            <p className="text-xs text-fog">
              <Summary group={group} />
            </p>
          </div>
          {group.category && (
            <Link
              href={`/category/${group.category.slug}`}
              className="shrink-0 rounded-lg bg-raised px-3 py-2 text-xs font-semibold text-mist transition-colors hover:text-paper"
            >
              {t("Show live channels")}
            </Link>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Close")}
            className="flex size-9 shrink-0 items-center justify-center rounded-lg text-fog transition-colors hover:bg-hover hover:text-paper"
          >
            <X className="size-[18px]" />
          </button>
        </header>
        <div data-lenis-prevent className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain px-5 pb-5 [scrollbar-width:thin]">
          {children}
        </div>
      </div>
    </dialog>
  );
}

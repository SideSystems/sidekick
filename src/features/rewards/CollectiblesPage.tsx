import { memo, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { X } from "@/components/animate-ui/icons/x";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { Panel } from "@/components/Panel";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { getCollectibles, getEventRewards, rewardKindLabel, type Collectible, type EventReward } from "@/kick/unofficial/gamification";
import { useKickSessionPossible, noKickSessionOnLinuxHint, useKickSession } from "@/features/auth/kickSession";
import { signIn } from "@/features/auth/session";
import { ErrorLine } from "./DropsPage";
import { PageHeader, Tabs } from "./pageParts";
import { LoadMore } from "@/features/categories/browseParts";
import { t } from "@/i18n";

/** Cards render in batches as you scroll, so a first paint never decodes hundreds of images. */
const BATCH = 48;

const RARITIES = ["mythic", "legendary", "epic", "rare", "uncommon", "common"] as const;

const RARITY_STYLE: Record<string, string> = {
  common: "text-mist",
  uncommon: "text-[#5ee36a]",
  rare: "text-[#4fa8ff]",
  epic: "text-[#b57bff]",
  legendary: "text-amber",
  mythic: "text-[#ff5fa2]",
};

type Filter = "owned" | "all";
type Kind = "all" | "badge" | "emote";

/** Badges and emotes from Kick's daily rewards (what you own, and what's left to collect), and prizes won from event boxes. */
export function CollectiblesPage() {
  const session = useKickSession((s) => s.status);
  const kickSessionPossible = useKickSessionPossible();
  const prizes =
    useQuery({ queryKey: ["event-rewards"], queryFn: getEventRewards, enabled: session === "connected", staleTime: 60_000 }).data ?? [];
  const events = [...new Set(prizes.map((p) => p.event).filter(Boolean))];
  /** "daily", or an event's name. */
  const [source, setSource] = useState("daily");
  const [filter, setFilter] = useState<Filter>("owned");
  const [kind, setKind] = useState<Kind>("all");
  const [limit, setLimit] = useState(BATCH);
  const [open, setOpen] = useState<Collectible | null>(null);
  const items = useQuery({ queryKey: ["collectibles"], queryFn: getCollectibles, enabled: session === "connected", staleTime: 5 * 60_000 });

  const shown = useMemo(() => {
    const list = (items.data ?? []).filter((c) => (filter === "all" || c.owned) && (kind === "all" || c.type === kind));
    const rank = (c: Collectible) => RARITIES.indexOf(c.rarity as (typeof RARITIES)[number]);
    return list.sort((a, b) => Number(b.owned) - Number(a.owned) || rank(a) - rank(b) || a.name.localeCompare(b.name));
  }, [items.data, filter, kind]);

  const owned = items.data?.filter((c) => c.owned).length ?? 0;
  // A new filter starts from the first batch again.
  useEffect(() => setLimit(BATCH), [filter, kind]);

  return (
    <Panel>
      <div
        data-bp-page
        className="mx-auto flex max-w-[1300px] flex-col gap-6 px-8 py-8 [[data-bp]_&]:max-w-[1700px] [[data-bp]_&]:px-10 [[data-bp]_&]:pb-24"
      >
        <PageHeader
          icon={<Sparkles animateOnHover animateOnTap size={24} />}
          title={t("Collectibles")}
          subtitle={
            items.data
              ? t("{owned} of {length} collected · earned from daily rewards", { owned: owned, length: items.data.length })
              : t("Earned from daily rewards")
          }
        >
          <div className="flex flex-wrap gap-2">
            {events.length > 0 && (
              <Tabs value={source} onChange={setSource} options={[["daily", "Daily rewards"], ...events.map((e) => [e, e] as const)]} />
            )}
            {source === "daily" && (
              <>
                <Tabs
                  value={kind}
                  onChange={setKind}
                  options={[
                    ["all", "All"],
                    ["badge", "Badges"],
                    ["emote", "Emotes"],
                  ]}
                />
                <Tabs
                  value={filter}
                  onChange={setFilter}
                  options={[
                    ["owned", "Owned"],
                    ["all", "Everything"],
                  ]}
                />
              </>
            )}
          </div>
        </PageHeader>
        {source !== "daily" ? (
          <EventPrizes prizes={prizes.filter((p) => p.event === source)} />
        ) : session !== "connected" ? (
          <Notice
            title={kickSessionPossible ? t("Sign in to kick.com to see your collectibles") : noKickSessionOnLinuxHint()}
            action={
              kickSessionPossible && (
                <Button variant="primary" size="sm" onClick={() => void signIn()}>
                  {t("Sign in")}
                </Button>
              )
            }
          >
            {t("Collectibles are kept on your Kick account.")}
          </Notice>
        ) : items.error ? (
          <ErrorLine error={items.error} onRetry={() => void items.refetch()} />
        ) : (
          <div className="-m-3 grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4 [[data-bp]_&]:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] [[data-bp]_&]:gap-6 p-3">
            {items.data
              ? shown.slice(0, limit).map((item) => <CollectibleCard key={item.id} item={item} onOpen={setOpen} />)
              : Array.from({ length: 12 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] rounded-xl" />)}
          </div>
        )}
        {source === "daily" && items.data && shown.length === 0 && <p className="text-[0.8125rem] text-fog">{t("Nothing here yet.")}</p>}
        {source === "daily" && items.data && limit < shown.length && (
          <LoadMore key={limit} active loading={false} onVisible={() => setLimit((n) => n + BATCH)} />
        )}
        {open && <CardPreview item={open} onClose={() => setOpen(null)} />}
      </div>
    </Panel>
  );
}

/** What an event box gave (kick.com/drops/rewards): Kick keeps these apart from the collectibles. */
function EventPrizes({ prizes }: { prizes: EventReward[] }) {
  const rank = (r: EventReward) => RARITIES.indexOf(r.rarity as (typeof RARITIES)[number]);
  return (
    <div className="-m-3 grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-4 p-3 [[data-bp]_&]:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] [[data-bp]_&]:gap-6">
      {[...prizes]
        .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
        .map((prize) => (
          <div key={prize.id} className="bp-card flex flex-col gap-1.5">
            <div className="bp-thumb aspect-[3/4] w-full overflow-hidden rounded-xl bg-raised p-4 ring-1 ring-white/[0.05]">
              {prize.imageUrl && (
                <img src={prize.imageUrl} alt="" loading="lazy" decoding="async" draggable={false} className="size-full object-contain" />
              )}
            </div>
            <div className="flex items-center justify-between gap-2 px-0.5">
              <p
                className="bp-title truncate text-xs font-medium text-paper [[data-bp]_&]:text-base [[data-bp]_&]:font-semibold"
                title={prize.name || undefined}
              >
                {prize.name || <span className="text-fog">{rewardKindLabel(prize.type)}</span>}
              </p>
              <span
                className={cn(
                  "shrink-0 text-[0.625rem] font-semibold capitalize [[data-bp]_&]:text-sm",
                  RARITY_STYLE[prize.rarity] ?? "text-mist",
                )}
              >
                {prize.rarity}
              </span>
            </div>
          </div>
        ))}
    </div>
  );
}

/**
 * One card: a 320 px thumbnail (not the 2356 px original), skipped by layout and
 * paint while off screen (content-visibility). Unowned cards are only dimmed —
 * a CSS filter on hundreds of images is what made scrolling stutter.
 */
const CollectibleCard = memo(function CollectibleCard({ item, onOpen }: { item: Collectible; onOpen(item: Collectible): void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className={cn(
        "bp-card group flex flex-col gap-1.5 text-left [contain-intrinsic-size:auto_240px] [content-visibility:auto]",
        !item.owned && "opacity-40 hover:opacity-80",
      )}
    >
      <div className="bp-thumb aspect-[3/4] w-full overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05] transition-transform duration-150 ease-out-quick group-hover:-translate-y-0.5">
        {item.thumbUrl && (
          <img
            src={item.thumbUrl}
            alt=""
            width={320}
            height={424}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="size-full object-cover"
          />
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-0.5">
        <p
          className="bp-title truncate text-xs font-medium text-paper [[data-bp]_&]:text-base [[data-bp]_&]:font-semibold"
          title={item.name || undefined}
        >
          {item.name || <span className="text-fog capitalize">{item.type}</span>}
        </p>
        <span
          className={cn(
            "shrink-0 text-[0.625rem] font-semibold capitalize [[data-bp]_&]:text-sm",
            RARITY_STYLE[item.rarity] ?? "text-mist",
          )}
        >
          {item.rarity}
        </span>
      </div>
    </button>
  );
});

/** The full-size card, loaded only when asked for. */
function CardPreview({ item, onClose }: { item: Collectible; onClose(): void }) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={item.name || item.type}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-8 motion-safe:animate-[fade-in_150ms_ease-out]"
    >
      <div className="relative aspect-[3/4] h-[min(80vh,720px)] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]">
        {/* The thumbnail shows at once; the original fades in over it. */}
        {item.thumbUrl && <img src={item.thumbUrl} alt="" className="absolute inset-0 size-full rounded-2xl object-cover" />}
        {item.cardUrl && (
          <img
            src={item.cardUrl}
            alt=""
            decoding="async"
            onLoad={() => setLoaded(true)}
            className={cn(
              "absolute inset-0 size-full rounded-2xl object-cover transition-opacity duration-300",
              loaded ? "opacity-100" : "opacity-0",
            )}
          />
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close")}
          data-bp-land
          className="absolute -top-3 -right-3 flex size-8 [[data-bp]_&]:size-12 items-center justify-center rounded-full bg-raised text-paper ring-1 ring-white/10 hover:bg-hover"
        >
          <X animateOnHover animateOnTap className="size-4" />
        </button>
        <p className="absolute -bottom-8 left-0 right-0 text-center text-xs text-mist [[data-bp]_&]:-bottom-10 [[data-bp]_&]:text-lg">
          <span className={cn("font-semibold capitalize", RARITY_STYLE[item.rarity])}>{item.rarity}</span> {item.type}
          {item.owned ? t(" · owned") : t(" · not collected yet")}
        </p>
      </div>
    </div>,
    document.body,
  );
}

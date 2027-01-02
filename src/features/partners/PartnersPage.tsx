import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { KEY_BASE, KEY_NEUTRAL, KEY_PRIMARY } from "@/components/buttonStyles";
import { LiveSignal } from "@/components/LiveSignal";
import { Panel } from "@/components/Panel";
import { NowPlaying } from "@/features/integrations/NowPlaying";
import { channelHref } from "@/lib/channelKey";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { PartnerSeal } from "./PartnerBadge";
import { EveryPartner } from "./PartnerCarousel";
import { PartnerPerks } from "./PartnerPerks";
import { PARTNER_STATUS, usePartnerMe } from "./partners";
import { onStage } from "./partnerStage";
import { openPartnerWizard } from "./partnerWizardStore";
import { PixelPicture } from "./PixelPicture";
import { usePartnerPeople } from "./usePartnerStreams";

/** How long a live partner stays on the stage before the next one. */
const ROTATE_MS = 8_000;
/** A pointer only passing over the names doesn't change the picture for each of them. */
const HOVER_MS = 110;
/** The names on the stage, as large as it lets them be. */
const NAME =
  "rounded-md pr-3 font-display text-[clamp(2.5rem,min(14cqh,6.2cqw),5.25rem)] leading-[1.08] font-extrabold tracking-[-0.045em] -outline-offset-2";

/** SideKick Partners: who they are, what they get, and how to become one. */
export function PartnersPage() {
  return (
    <Panel>
      <Stage />
      <EveryPartner />
      <PartnerPerks />
      <Join />
    </Panel>
  );
}

/** The most watched partners' names over one partner's stream. Live ones take turns; pointing at a name (or focusing it) shows that partner. */
function Stage() {
  const { people: everyone, loading } = usePartnerPeople();
  const people = loading ? [] : onStage(everyone);
  const status = usePartnerMe().data?.status ?? null;
  const [picked, setPicked] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const current = people.find((p) => p.partner.slug === picked) ?? people[0];

  const liveSlugs = people
    .filter((p) => p.stream)
    .map((p) => p.partner.slug)
    .join();
  const currentSlug = current?.partner.slug;
  useEffect(() => {
    const live = liveSlugs.split(",");
    if (paused || live.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setTimeout(() => setPicked(live[(live.indexOf(currentSlug ?? "") + 1) % live.length]!), ROTATE_MS);
    return () => clearTimeout(timer);
  }, [liveSlugs, currentSlug, paused]);

  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(hover.current), []);

  const avatar = current?.avatarUrl ?? null;
  const thumbnail = current?.stream?.thumbnailUrl ?? null;
  const invite = status !== "approved" && status !== "pending";

  return (
    <section
      aria-label={t("SideKick Partners")}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="@container-size relative isolate h-[66vh] max-h-[760px] min-h-[520px] overflow-hidden bg-ink"
    >
      <div className="absolute inset-0 -z-10">
        <PixelPicture src={thumbnail ?? avatar} id={currentSlug ?? ""} soft={!thumbnail} />
        <div className="absolute inset-0 bg-[radial-gradient(70%_75%_at_100%_100%,color-mix(in_srgb,var(--color-ink)_92%,transparent)_0%,color-mix(in_srgb,var(--color-ink)_70%,transparent)_45%,transparent_100%),linear-gradient(90deg,color-mix(in_srgb,var(--color-ink)_84%,transparent)_0%,color-mix(in_srgb,var(--color-ink)_35%,transparent)_46%,transparent_70%),linear-gradient(0deg,color-mix(in_srgb,var(--color-ink)_88%,transparent)_0%,transparent_55%)]" />
      </div>

      <header className="absolute top-10 left-12 max-w-md">
        <h1 className="font-display text-[1.625rem] leading-tight font-semibold tracking-[-0.02em] text-paper">{t("SideKick Partners")}</h1>
        <p className="mt-2 text-sm text-mist">
          {t("Streamers who support SideKick. In return, SideKick shows them to everyone who uses it.")}
        </p>
      </header>

      <ul className="absolute bottom-8 left-12 flex max-w-[56%] flex-col items-start pr-4">
        {people.map(({ partner, stream }) => {
          const on = partner.slug === currentSlug;
          return (
            <li key={partner.slug} className="max-w-full">
              <Link
                href={channelHref(partner.slug)}
                onPointerEnter={() => {
                  clearTimeout(hover.current);
                  hover.current = setTimeout(() => setPicked(partner.slug), HOVER_MS);
                }}
                onPointerLeave={() => clearTimeout(hover.current)}
                onFocus={() => setPicked(partner.slug)}
                className={cn(
                  NAME,
                  "flex items-center gap-[0.2em] transition-[color,translate] duration-300 ease-out-quick",
                  on ? "translate-x-3 text-paper" : "text-paper/50",
                )}
              >
                <span className="-my-[0.14em] truncate py-[0.14em] pr-[0.06em]">{partner.name}</span>
                {stream && (
                  <span role="img" aria-label={t("Live")} className="mt-[0.12em] size-[0.16em] min-h-1.5 min-w-1.5 shrink-0 bg-signal" />
                )}
              </Link>
            </li>
          );
        })}
        {invite && (
          <li>
            <button
              type="button"
              aria-label={t("Become a partner")}
              onClick={() => openPartnerWizard("page")}
              className={cn(
                NAME,
                "text-transparent transition-colors duration-200 [-webkit-text-stroke:2px_color-mix(in_srgb,var(--color-paper)_75%,transparent)] hover:text-signal hover:[-webkit-text-stroke-color:var(--color-signal)]",
              )}
            >
              {t("You?")}
            </button>
          </li>
        )}
      </ul>

      {current && (
        <div className="absolute right-10 bottom-10 flex w-[min(380px,36%)] flex-col items-start gap-3.5">
          <div className="flex max-w-full items-center gap-2.5">
            <Avatar src={avatar} name={current.partner.name} size={40} live={current.stream !== null} />
            <span className="truncate text-lg font-semibold text-paper">{current.partner.name}</span>
            <PartnerSeal className="size-5" />
          </div>
          {current.stream ? (
            <>
              <p className="line-clamp-2 text-xl leading-snug font-semibold tracking-[-0.015em] text-paper">{current.stream.title}</p>
              {current.stream.category && <p className="-mt-2 text-sm text-mist">{current.stream.category.name}</p>}
              <LiveSignal viewers={current.stream.viewers} startedAt={current.stream.startedAt} />
            </>
          ) : (
            <p className="text-sm text-mist">{t("Not live right now")}</p>
          )}
          <NowPlaying key={current.partner.slug} slug={current.partner.slug} variant="vinyl" always />
          <Link
            href={channelHref(current.partner.slug)}
            className={cn(
              "mt-1 inline-flex h-11 items-center justify-center rounded-lg px-5 text-sm font-semibold",
              KEY_BASE,
              current.stream ? KEY_PRIMARY : KEY_NEUTRAL,
            )}
          >
            {current.stream ? t("Watch now") : t("Open channel")}
          </Link>
        </div>
      )}
    </section>
  );
}

/** The invitation at the end, or where the streamer's own application or partnership stands. */
function Join() {
  const status = usePartnerMe().data?.status ?? null;
  const [, navigate] = useLocation();
  const [headline, line] = PARTNER_STATUS[status ?? "none"];
  return (
    <section className="flex flex-wrap items-end justify-between gap-8 bg-signal px-12 py-14 text-signal-ink">
      <div>
        <h2 className="max-w-[9em] font-display text-[clamp(2.75rem,6vw,5.25rem)] leading-none font-extrabold tracking-[-0.045em] text-balance">
          {t(headline)}
        </h2>
        <p className="mt-4 text-lg font-medium">{t(line)}</p>
      </div>
      <button
        type="button"
        onClick={() => (status === "approved" ? navigate("/dashboard") : openPartnerWizard("page"))}
        className="h-14 shrink-0 rounded-xl bg-ink px-7 text-base font-semibold text-paper outline-offset-4 transition-[scale,background-color] duration-150 ease-out-quick hover:bg-raised active:scale-[0.97]"
      >
        {status === "approved" ? t("Set up my channel") : status === "pending" ? t("Open") : t("Become a partner")}
      </button>
    </section>
  );
}

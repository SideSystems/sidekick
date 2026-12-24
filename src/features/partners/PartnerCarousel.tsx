import { Link } from "wouter";
import { Avatar } from "@/components/Avatar";
import { Carousel } from "@/components/Carousel";
import { SectionLabel } from "@/components/Notice";
import { SeeAll } from "@/components/SeeAll";
import { StreamCardView } from "@/features/channel/StreamCardView";
import { usePrefetchChannel } from "@/features/channel/prefetchChannel";
import { channelHref } from "@/lib/channelKey";
import { t } from "@/i18n";
import type { StagePartner } from "./partnerStage";
import { usePartnerPeople, usePartnerStreams } from "./usePartnerStreams";

/** Home's row of the partners who are live, most watched first. Hidden when nobody is. */
export function LivePartners() {
  const { streams } = usePartnerStreams();
  if (!streams?.length) return null;
  return (
    <Carousel
      header={<SectionLabel count={streams.length}>{t("SideKick Partners")}</SectionLabel>}
      more={<SeeAll href="/partners/all">{t("See all")}</SeeAll>}
    >
      {streams.map((stream) => (
        <StreamCardView key={stream.userId} stream={stream} />
      ))}
    </Carousel>
  );
}

/** Every partner in one row, on the Partners page: the live ones first, then the rest. */
export function EveryPartner() {
  const { people, loading } = usePartnerPeople();
  if (loading || people.length === 0) return null;
  return (
    <div className="px-12 pt-10 pb-12">
      <Carousel
        header={<SectionLabel count={people.length}>{t("All partners")}</SectionLabel>}
        more={<SeeAll href="/partners/all">{t("See all")}</SeeAll>}
      >
        {people.map((person) =>
          person.stream ? (
            <StreamCardView key={person.partner.slug} stream={person.stream} />
          ) : (
            <OfflineCard key={person.partner.slug} person={person} />
          ),
        )}
      </Carousel>
    </div>
  );
}

/** A partner who isn't streaming, in the size of a stream card: their picture, soft, behind it in small. */
function OfflineCard({ person: { partner, avatarUrl } }: { person: StagePartner }) {
  const prefetch = usePrefetchChannel(partner.slug);
  return (
    <Link href={channelHref(partner.slug)} {...prefetch} className="group flex flex-col gap-3 rounded-xl outline-offset-4">
      <span className="relative grid aspect-video place-items-center overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.05] transition-[translate] duration-150 ease-out-quick group-hover:-translate-y-1">
        {avatarUrl && (
          <img
            src={avatarUrl}
            alt=""
            loading="lazy"
            draggable={false}
            referrerPolicy="no-referrer"
            className="absolute inset-0 size-full scale-125 object-cover opacity-35 blur-xl"
          />
        )}
        <Avatar src={avatarUrl} name={partner.name} size={64} />
      </span>
      <span className="min-w-0">
        <span className="block truncate text-[0.8125rem] font-semibold text-paper transition-colors duration-150 group-hover:text-signal">
          {partner.name}
        </span>
        <span className="block text-xs text-fog">{t("Offline")}</span>
      </span>
    </Link>
  );
}

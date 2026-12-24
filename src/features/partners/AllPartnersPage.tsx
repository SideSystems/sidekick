import { useState } from "react";
import { Notice } from "@/components/Notice";
import { Figure, FilterField, PageHeader, SectionTitle, Segmented } from "@/components/PageKit";
import { Panel } from "@/components/Panel";
import { SeeAll } from "@/components/SeeAll";
import { StreamCardView } from "@/features/channel/StreamCardView";
import { OfflineTile } from "@/features/following/OfflineTile";
import { describeError } from "@/kick/errors";
import { t } from "@/i18n";
import { usePartnerPeople } from "./usePartnerStreams";

type Show = "all" | "live" | "offline";

/** Every SideKick Partner, laid out like Following: the live ones as stream cards, the rest as small tiles. */
export function AllPartnersPage() {
  const { people, loading, error } = usePartnerPeople();
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const needle = query.trim().toLowerCase();
  const matching = people.filter(({ partner }) => !needle || partner.name.toLowerCase().includes(needle) || partner.slug.includes(needle));
  const live = matching.flatMap((p) => (p.stream ? [p.stream] : []));
  const offline = matching.filter((p) => !p.stream);
  const liveTotal = people.filter((p) => p.stream).length;
  return (
    <Panel>
      <PageHeader
        title={t("SideKick Partners")}
        summary={
          <>
            <Figure value={liveTotal} label={t("live")} live />
            <Figure value={people.length} label={t("channels")} />
            <SeeAll href="/partners">{t("About the partnership")}</SeeAll>
          </>
        }
        tools={<FilterField value={query} onChange={setQuery} placeholder={t("Filter partners")} />}
      >
        <Segmented<Show>
          label={t("Show")}
          value={show}
          onChange={setShow}
          options={[
            { value: "all", label: t("All"), count: people.length },
            { value: "live", label: t("Live"), count: liveTotal },
            { value: "offline", label: t("Offline"), count: people.length - liveTotal },
          ]}
        />
      </PageHeader>
      <div className="flex flex-col gap-8 px-8 pb-8">
        {error && (
          <Notice tone="error" title={t("Live status is out of date")}>
            {describeError(error)}
          </Notice>
        )}
        {show !== "offline" && live.length > 0 && (
          <section className="flex flex-col gap-4">
            <SectionTitle count={live.length}>{t("Live")}</SectionTitle>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-5 gap-y-7">
              {live.map((stream) => (
                <StreamCardView key={stream.userId} stream={stream} />
              ))}
            </div>
          </section>
        )}
        {show !== "live" && !loading && offline.length > 0 && (
          <section className="flex flex-col gap-4">
            <SectionTitle count={offline.length}>{t("Offline")}</SectionTitle>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-2">
              {offline.map(({ partner, avatarUrl }) => (
                <OfflineTile key={partner.slug} channel={{ slug: partner.slug, name: partner.name, avatarUrl }} />
              ))}
            </ul>
          </section>
        )}
        {!loading && (show === "live" ? live : show === "offline" ? offline : matching).length === 0 && (
          <p className="text-[0.8125rem] text-fog">{t("Nothing here yet.")}</p>
        )}
      </div>
    </Panel>
  );
}

import { lazy, Suspense } from "react";
import { useIsPartner } from "../partners";

// The blocks are only ever needed on a partner's channel, so they stay out of what the app loads at start.
const PartnerLayout = lazy(() => import("./PartnerLayout").then((m) => ({ default: m.PartnerLayout })));

/** A partner's own blocks, between the channel's header and its sections. */
export function ChannelLayout({ slug, live }: { slug: string; live: boolean }) {
  if (!useIsPartner(slug)) return null;
  return (
    <Suspense fallback={null}>
      <PartnerLayout key={slug} slug={slug} live={live} />
    </Suspense>
  );
}

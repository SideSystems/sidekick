import { usePartnerSwitches } from "../partners";
import { LayoutGrid } from "./LayoutGrid";
import type { Paint } from "./paint";
import { useChannelLayout } from "./useChannelLayout";

/** Nothing while loading, after an error, or with no blocks. */
export function PartnerLayout({ slug, live, page }: { slug: string; live: boolean; page?: Paint }) {
  const layout = useChannelLayout(slug);
  const { blerpName } = usePartnerSwitches(slug);
  if (!layout?.blocks.length) return null;
  return (
    <div className="pb-8">
      <LayoutGrid layout={layout} page={page} ctx={{ slug, live, blerpName, interactive: true }} />
    </div>
  );
}

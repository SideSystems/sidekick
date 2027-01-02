import { usePartnerSwitches } from "../partners";
import { LayoutGrid } from "./LayoutGrid";
import { useChannelLayout } from "./useChannelLayout";

/** Nothing while loading, after an error, or with no blocks. */
export function PartnerLayout({ slug, live }: { slug: string; live: boolean }) {
  const layout = useChannelLayout(slug);
  const { blerpName } = usePartnerSwitches(slug);
  if (!layout?.blocks.length) return null;
  return (
    <div className="pb-8">
      <LayoutGrid layout={layout} ctx={{ slug, live, blerpName, interactive: true }} />
    </div>
  );
}

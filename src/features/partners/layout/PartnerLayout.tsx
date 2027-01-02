import { usePartnerSwitches } from "../partners";
import { LayoutGrid } from "./LayoutGrid";
import type { Paint } from "./paint";
import { ownFiles, useOwnPictures } from "./pictures";
import { useChannelLayout } from "./useChannelLayout";

/** Nothing while loading, after an error, or with no blocks. */
export function PartnerLayout({ slug, live, page }: { slug: string; live: boolean; page?: Paint }) {
  const layout = useChannelLayout(slug);
  const { blerpName } = usePartnerSwitches(slug);
  // Those of the page and the chat load with the page, and only when the viewer has them on.
  useOwnPictures(ownFiles([layout?.blocks, layout?.theme, layout?.zone]));
  if (!layout?.blocks.length) return null;
  return (
    <div className="pb-8">
      <LayoutGrid layout={layout} page={page} ctx={{ slug, live, blerpName, interactive: true }} />
    </div>
  );
}

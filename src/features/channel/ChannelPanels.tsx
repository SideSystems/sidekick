import { useQuery } from "@tanstack/react-query";
import { openExternal } from "@/lib/open";
import { linkify } from "@/lib/linkify";
import { getChannelPanels, type ChannelPanel } from "@/kick/unofficial/channelPanels";
import { useSettled } from "@/hooks/useSettled";

/** Panels rarely change; no need to refetch while watching. */
const PANELS_STALE_MS = 10 * 60_000;
/** Below the fold: wait slightly longer than the header/chat bars so secondary requests don't fire in one wave. */
const PANELS_SETTLE_MS = 4_500;
/** The grid's gap-x-6. */
const GAP_PX = 24;

/** The broadcaster's panels (image + text blocks), laid out like kick.com. */
export function ChannelPanels({ slug }: { slug: string }) {
  const panels = useQuery({
    queryKey: ["channel-panels", slug],
    queryFn: () => getChannelPanels(slug),
    enabled: useSettled(slug, PANELS_SETTLE_MS),
    staleTime: PANELS_STALE_MS,
  });
  if (!panels.data?.length) return null;
  // No more columns than panels, so a wide window isn't left empty on the right; at least four, so a lone picture stays small.
  const columns = Math.max(4, panels.data.length);

  return (
    <div
      className="grid items-start gap-x-6 gap-y-8 motion-safe:animate-[page-in_150ms_var(--ease-out-quick)]"
      style={{ gridTemplateColumns: `repeat(auto-fill, minmax(max(220px, (100% - ${(columns - 1) * GAP_PX}px) / ${columns}), 1fr))` }}
    >
      {panels.data.map((panel) => (
        <Panel key={panel.id} panel={panel} />
      ))}
    </div>
  );
}

function Panel({ panel }: { panel: ChannelPanel }) {
  const { title, description, link, imageUrl } = panel;
  const image = imageUrl && <img src={imageUrl} alt={title ?? ""} loading="lazy" draggable={false} className="w-full rounded-lg" />;

  return (
    <article className="min-w-0">
      {image &&
        (link ? (
          <button
            type="button"
            onClick={() => void openExternal(link)}
            title={link}
            className="block w-full rounded-lg transition-[filter] duration-150 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-signal"
          >
            {image}
          </button>
        ) : (
          image
        ))}
      {title && <h3 className="mt-3 font-display text-sm font-semibold text-paper">{title}</h3>}
      {description && (
        <p className="mt-3 text-[0.8125rem] leading-relaxed break-words whitespace-pre-line text-mist" data-selectable>
          {linkify(description).map((part, i) =>
            part.kind === "text" ? (
              part.text
            ) : (
              <button
                key={i}
                type="button"
                onClick={() => void openExternal(part.url)}
                title={part.url}
                className="inline font-medium break-all text-signal hover:underline"
              >
                {part.text}
              </button>
            ),
          )}
        </p>
      )}
    </article>
  );
}

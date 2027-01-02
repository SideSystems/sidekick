import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { Channel } from "@/kick/types";
import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { setChannelInfo, useUi } from "@/app/ui";
import { ChannelHeader } from "@/features/channel/ChannelHeader";
import { ChannelMedia } from "@/features/channel/ChannelMedia";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { t } from "@/i18n";

/**
 * Big Picture shows a stream as a theatre: the video and the chat, nothing else. What the regular page has under the video (about,
 * links, videos, clips) is reached through the channel here, as on a TV app where you open the channel to see more.
 */
export function ChannelInfoDialog({
  slug,
  channel,
  identity,
}: {
  slug: string;
  channel: Channel | null | undefined;
  identity: ChannelIdentity | null;
}) {
  const open = useUi((s) => s.channelInfo);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => () => setChannelInfo(false), []);
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // A layer open inside the dialog (a clip, a dropdown) closes first.
      const layers = document.querySelectorAll('[role="dialog"]');
      const onTop = layers[layers.length - 1] === rootRef.current;
      if (event.key === "Escape" && onTop && !document.querySelector("[data-escape-layer]")) {
        event.stopPropagation();
        setChannelInfo(false);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("Channel info")}
      onPointerDown={(e) => e.target === e.currentTarget && setChannelInfo(false)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-8 motion-safe:animate-[fade-in_150ms_var(--ease-out-quick)]"
    >
      <div className="relative flex h-[min(860px,100%)] w-[min(1100px,100%)] flex-col gap-5 overflow-y-auto rounded-2xl border border-seam-strong bg-graphite p-6 [scrollbar-width:none]">
        <button
          type="button"
          aria-label={t("Close channel info")}
          onClick={() => setChannelInfo(false)}
          className={cn(
            "absolute top-4 right-4 z-10 flex size-10 items-center justify-center rounded-xl text-mist hover:text-paper",
            KEY_BASE,
            KEY_NEUTRAL,
          )}
        >
          <X className="size-5" />
        </button>
        {channel && identity ? <ChannelHeader channel={channel} identity={identity} alone /> : null}
        <ChannelMedia slug={slug} name={identity?.name ?? slug} />
      </div>
    </div>,
    document.body,
  );
}

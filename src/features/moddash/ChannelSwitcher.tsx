import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { Check, ChevronDown, EyeOff } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { LivePill } from "@/components/LiveSignal";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import { getModeratedChannels, type ModeratedChannel } from "@/kick/unofficial/modTools";
import { useChannel } from "@/features/channel/useChannel";
import { t } from "@/i18n";

const MENU_WIDTH = 260;

/** One channel in the list: its avatar (ringed while it is live), its name and a LIVE pill. */
function ChannelRow({ channel, current, onPick }: { channel: ModeratedChannel; current: boolean; onPick(): void }) {
  return (
    <button
      type="button"
      role="menuitemradio"
      aria-checked={current}
      onClick={onPick}
      className={cn(
        "flex h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[0.8125rem] transition-colors hover:bg-hover",
        channel.live ? "text-paper" : "text-fog",
      )}
    >
      {/* Offline channels are dimmed, like on kick.com. */}
      <Avatar
        src={channel.avatarUrl}
        name={channel.username}
        size={26}
        live={channel.live}
        className={cn(!channel.live && "opacity-50 grayscale")}
      />
      <span className="min-w-0 flex-1 truncate font-semibold">{channel.username}</span>
      {channel.live ? <LivePill /> : <EyeOff aria-label={t("Offline")} className="size-3.5 shrink-0" />}
      {current && <Check className="size-3.5 shrink-0 text-signal" />}
    </button>
  );
}

/**
 * The channel this dashboard is for, as a button that opens the channels the account can open a dashboard for
 * (its own and the ones it moderates), each with its avatar and whether it is live.
 */
export function ChannelSwitcher({ slug }: { slug: string }) {
  const [, navigate] = useLocation();
  const { channel, identity } = useChannel(slug);
  const channels = useQuery({
    queryKey: ["moderated-channels"],
    queryFn: getModeratedChannels,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!anchor) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!buttonRef.current?.contains(target) && !menuRef.current?.contains(target)) setAnchor(null);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setAnchor(null);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [anchor]);

  const current = slug.toLowerCase();
  const listed = channels.data ?? [];
  // The button shows the channel from the list when it is there, else what the channel's own lookup says.
  const here: ModeratedChannel = listed.find((c) => c.slug === current) ?? {
    slug: current,
    username: identity?.name ?? slug,
    avatarUrl: identity?.avatarUrl ?? null,
    live: channel.data?.live != null,
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setAnchor(anchor ? null : (buttonRef.current?.getBoundingClientRect() ?? null))}
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={t("Switch channel")}
        className={cn(
          "flex min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-[0.8125rem] font-semibold text-paper transition-colors hover:bg-hover",
          anchor && "bg-hover",
        )}
      >
        <Avatar src={here.avatarUrl} name={here.username} size={22} live={here.live} />
        <span className="truncate">{here.username}</span>
        {here.live && <LivePill />}
        <ChevronDown className="size-3.5 shrink-0 text-fog" />
      </button>
      {anchor &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={t("Channels")}
            style={{
              top: anchor.bottom + 6,
              left: Math.max(8, Math.min(anchor.left, window.innerWidth - MENU_WIDTH - 8)),
              width: MENU_WIDTH,
              maxHeight: window.innerHeight - anchor.bottom - 14,
            }}
            className="fixed z-50 overflow-y-auto rounded-2xl border border-seam-strong bg-graphite p-1.5 shadow-[var(--shadow-pop)]"
          >
            <p className="px-2 pt-1.5 pb-1 text-2xs font-semibold tracking-[0.06em] text-fog uppercase">{t("Access to other channels")}</p>
            {channels.isPending && <p className="px-2 py-2 text-xs text-fog">{t("Loading…")}</p>}
            {channels.error && (
              <p role="alert" className="px-2 py-2 text-xs text-alert">
                {describeError(channels.error)}
              </p>
            )}
            {listed.map((c) => (
              <ChannelRow
                key={c.slug}
                channel={c}
                current={c.slug === current}
                onPick={() => {
                  setAnchor(null);
                  if (c.slug !== current) navigate(`/c/${c.slug}/mod`);
                }}
              />
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

import { useSyncExternalStore } from "react";
import { Uptime } from "@/components/LiveSignal";
import { cn } from "@/lib/cn";
import { useChannel } from "@/features/channel/useChannel";
import type { ChatBuffer } from "@/features/chat/chatBuffer";
import { useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

const number = (n: number) => n.toLocaleString("en-US");

/**
 * The numbers a streamer watches, in one place: time live, viewers, subs, the ping to Kick's chat server (timed on its own every ten
 * seconds) and, once you have written something, how long that message took to reach Kick and come back. The Overview layout draws
 * them large.
 */
export function SideChatStats({ slug, buffer }: { slug: string; buffer: ChatBuffer | null }) {
  const layout = useSettings((s) => s.sideChatLayout);
  const showDelay = useSettings((s) => s.sideChatDelay);
  const channel = useChannel(slug).channel.data;
  const live = channel?.live ?? null;
  const subscribers = channel?.subscribers ?? null;
  const echoMs = useEcho(buffer);
  const pingMs = usePing(buffer);
  const big = layout === "overview";

  const item = (value: string, label: string, title?: string) => (
    <span className={cn("flex min-w-0", big ? "flex-col gap-0.5" : "items-baseline gap-1")} title={title}>
      <b
        className={cn(
          "font-medium text-paper tabular",
          big && "font-display text-[1.375rem] leading-none font-semibold tracking-[-0.02em]",
        )}
      >
        {value}
      </b>
      <span className={cn("text-fog", big ? "text-2xs" : "text-[0.6875rem]")}>{t(label)}</span>
    </span>
  );

  return (
    <div
      aria-label={t("Channel numbers")}
      className={cn(
        "flex shrink-0 flex-wrap items-center border-b border-seam font-mono text-fog",
        big ? "gap-x-6 gap-y-2 px-4 py-3.5" : "gap-x-3.5 gap-y-1 px-3.5 py-2 text-xs",
      )}
    >
      {live ? (
        <span
          className={cn("inline-flex items-center gap-1.5", big ? "text-[1.375rem] leading-none font-semibold text-paper" : "text-paper")}
        >
          <span className="size-1.5 rounded-full bg-signal" />
          {live.startedAt ? (
            <Uptime
              startedAt={live.startedAt}
              className={cn("text-paper", big ? "font-display text-[1.375rem] tracking-[-0.02em]" : "text-xs")}
            />
          ) : (
            t("Live")
          )}
        </span>
      ) : (
        <span className="inline-flex items-center gap-1.5">
          <span className="size-1.5 rounded-full bg-fog" />
          {t("Offline")}
        </span>
      )}
      {live && item(number(live.viewers), "watching")}
      {subscribers !== null && item(number(subscribers), "subs")}
      {showDelay &&
        item(pingMs === null ? "–" : `${Math.round(pingMs)} ms`, "ping", t("Round trip to Kick's chat server, timed every ten seconds."))}
      {showDelay &&
        echoMs !== null &&
        item(`${(echoMs / 1000).toFixed(1)} s`, "sent", t("How long your last message took to reach Kick and come back."))}
    </div>
  );
}

/** The latest ping to the chat server, or null before the first. */
function usePing(buffer: ChatBuffer | null): number | null {
  return useSyncExternalStore(
    (listener) => (buffer ? buffer.subscribePing(listener) : () => undefined),
    () => (buffer ? buffer.getPing() : null),
  );
}

/** The latest round trip of our own message, or null before the first. */
function useEcho(buffer: ChatBuffer | null): number | null {
  return useSyncExternalStore(
    (listener) => (buffer ? buffer.subscribe(listener) : () => undefined),
    () => (buffer ? buffer.getSnapshot().echoMs : null),
  );
}

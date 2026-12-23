import catchUpImage from "@/assets/latency/catch-up.gif";
import { cn } from "@/lib/cn";
import { Popover } from "@/components/Popover";
import { useSettings } from "@/features/settings/settings";
import { LatencyPanel } from "./LatencyPanel";
import { usePlaybackStats } from "./playbackStats";
import { flowVerdict } from "./streamFlow";
import { t } from "@/i18n";

/**
 * "● Latency 0.7s" — buffered latency, the same measure the Enhancer extension
 * shows on kick.com, so the two are directly comparable. Click opens the window
 * with everything about it (how the stream arrives, jump to live, the reserve).
 */
export function LatencyBadge() {
  const bufferLatency = usePlaybackStats((s) => s.bufferLatency);
  const rate = usePlaybackStats((s) => s.playbackRate);
  // Sped up by the viewer while rewound is not catching up.
  const catchingUp = usePlaybackStats((s) => s.playbackRate >= 1.005 && s.rewind === null);
  const unstable = usePlaybackStats((s) => s.unstable);
  const goodUpTo = usePlaybackStats((s) => s.goodUpTo);
  // Not the latency itself: it is unknown for a moment after a seek or pause, which must not close the open window.
  const flow = usePlaybackStats((s) => s.flow);
  const visible = useSettings((s) => s.showLatency);
  if (!visible || !flow) return null;

  const verdict = flowVerdict(flow, unstable);
  const good = verdict !== "uneven" && verdict !== "slow" && (bufferLatency ?? 0) <= Math.max(goodUpTo, 1);
  return (
    <Popover
      label={t("Stream latency")}
      fixed
      className="w-80"
      trigger={(open) => (
        <span
          title={t("How the stream is doing")}
          className={cn(
            "inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-2xs text-mist hover:bg-hover hover:text-paper",
            open && "bg-hover text-paper",
          )}
        >
          <span className={cn("size-1.5 rounded-full", good ? "bg-ok" : "bg-amber")} />
          {/* In a chat beside the video the number says it by itself. */}
          <span className="@max-[40rem]/chathead:hidden">{t("Latency")}</span>
          <span className="font-mono tabular text-paper">{bufferLatency === null ? "–" : `${bufferLatency.toFixed(2)}s`}</span>
          {catchingUp && <img src={catchUpImage} alt="" className="h-4 w-auto" />}
          {Math.abs(rate - 1) >= 0.005 && (
            <span className="font-mono tabular text-fog @max-[40rem]/chathead:hidden">{rate.toFixed(2)}×</span>
          )}
        </span>
      )}
    >
      {(close) => <LatencyPanel onClose={close} />}
    </Popover>
  );
}

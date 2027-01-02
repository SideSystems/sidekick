import { Play } from "lucide-react";
import { Button } from "@/components/Button";
import { Section } from "@/features/settings/controls";
import { t } from "@/i18n";
import { playHideChannelTip } from "./HideChannelTip";
import { playSupportersWelcome } from "./SupportersWelcome";
import { playMultiDragTip } from "./MultiDragTip";
import { playPanelsTip } from "./PanelsTip";
import { playJumpListTip } from "./JumpListTip";
import { playLatencyTip } from "./LatencyTip";
import { canFollowStream } from "@/features/player/streamFlow";
import { platform } from "@/lib/platform";
import { playGuide } from "@/features/guides/GuideDialog";

/** The animated how-to tips that come after an update, newest first, then the guides that only live here. */
const TIPS = [
  { title: "Support the development of SideKick", hint: "The heart in the title bar", play: playSupportersWelcome },
  {
    title: "Your channel your way",
    hint: "For SideKick Partners: the Streamer Dashboard",
    play: () => void import("@/features/partners/dashboard/DashboardTip").then((m) => m.playDashboardTip()),
  },
  ...(canFollowStream()
    ? [{ title: "Closer to live, fewer freezes", hint: "Click the latency above the chat", play: playLatencyTip }]
    : []),
  ...(platform === "windows"
    ? [{ title: "Your channels on the taskbar", hint: "Right-click SideKick on the taskbar", play: playJumpListTip }]
    : []),
  { title: "SideChat: your chat on top of the game", hint: "Account menu, SideChat", play: () => playGuide("sidechat") },
  { title: "Paste a picture into chat", hint: "Ctrl+V in the chat box", play: () => playGuide("paste") },
  { title: "SidePicker: your pictures and GIFs", hint: "The pictures button in the chat box", play: () => playGuide("sidepicker") },
  { title: "Open channels in panels", hint: "Middle click a channel, or a name in chat", play: playPanelsTip },
  { title: "Two streams, one move", hint: "Drag a channel onto the stream to watch both", play: playMultiDragTip },
  { title: "Hide a channel from the sidebar", hint: "Right-click a channel in the sidebar", play: playHideChannelTip },
];

export function TipsSection() {
  return (
    <Section>
      {TIPS.map((tip) => (
        <div key={tip.title} className="flex items-center justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist @max-2xl:flex-wrap">
          <span className="flex flex-col gap-0.5">
            {t(tip.title)}
            <span className="text-2xs text-fog">{t(tip.hint)}</span>
          </span>
          <Button
            size="sm"
            // Over Settings, which stays open: closing the tip lands back here.
            onClick={tip.play}
          >
            <Play className="size-3.5" />
            {t("Play")}
          </Button>
        </div>
      ))}
    </Section>
  );
}

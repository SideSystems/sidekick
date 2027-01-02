/** The whole channel page as viewers will see it with the blocks being edited, both while the stream runs and when it does not. */
import { Play, SmilePlus, User } from "lucide-react";
import blerpLogo from "@/assets/blerp.png";
import { Avatar } from "@/components/Avatar";
import { LivePill } from "@/components/LiveSignal";
import { OfflineHero } from "@/features/channel/OfflineChannel";
import { NowPlaying } from "@/features/integrations/NowPlaying";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { LayoutGrid } from "../layout/LayoutGrid";
import type { BlockContext } from "../layout/blocks/parts";
import { paintProps, type Paint } from "../layout/paint";
import { paintChannel } from "../layout/useChannelLook";
import { PartnerBadge } from "../PartnerBadge";
import type { EditableChannel } from "../partners";
import { useDraft } from "./draft";

/** Made-up people; the message in English, for `t()`. */
const CHAT = [
  { name: "nightowl", color: "#f2a65a", text: "Hi everyone!" },
  { name: "mossy", color: "#6fb1ff", text: "Nice blocks!" },
  { name: "pixelfox", color: "#e58cff", text: "When is the next stream?" },
  { name: "juniper", color: "#7be0a3", text: "It is in the schedule under the video" },
];

/** `background` off shows it as to a viewer who turned the partner's backgrounds off. `chatFirst`: with no room for both, the chat stays. */
export function ChannelPreview({
  channel,
  ctx,
  live,
  background,
  chatFirst,
}: {
  channel: EditableChannel;
  ctx: BlockContext;
  live: boolean;
  background: boolean;
  chatFirst: boolean;
}) {
  const { layout, spotifyHidden, blerpHidden } = useDraft((s) => s.content);
  const header = <Header channel={channel} live={live} spotify={!spotifyHidden} />;
  // As for a viewer with a card around the chat.
  const { page, chat } = paintChannel(background ? layout : {}, false);
  return (
    <div
      className={cn("@container/preview flex min-h-0 min-w-0 flex-1 gap-3", page && "rounded-2xl p-3")}
      style={{ background: page?.background }}
    >
      {/* The same measures as on the channel's page (ChannelPage). */}
      <div
        {...(page && paintProps(page))}
        className={cn(
          "relative min-w-0 flex-1 [container-type:size] [--info-row:96px]",
          chatFirst && "hidden @min-[700px]/preview:block",
          live ? "[--video-w:min(calc(100cqw-24px),calc((100cqh-var(--info-row))*16/9))]" : "[--video-w:calc(100cqw-24px)]",
        )}
      >
        <div className="absolute inset-0 overflow-y-auto [scrollbar-width:thin]">
          <div inert className="flex flex-col items-center gap-4">
            {live ? (
              <>
                <div className="grid aspect-video w-(--video-w) place-items-center rounded-2xl bg-gradient-to-br from-[#1c1c1f] to-black ring-1 ring-white/[0.06]">
                  <span className="flex flex-col items-center gap-3 text-sm text-white/60">
                    <Play aria-hidden className="size-10 fill-current" />
                    {t("Your stream is here")}
                  </span>
                </div>
                <div className="w-(--video-w)">{header}</div>
              </>
            ) : (
              <OfflineHero slug={channel.slug} avatarUrl={channel.avatarUrl}>
                {header}
              </OfflineHero>
            )}
          </div>
          <div className="mx-auto w-(--video-w) pt-6 pb-16">
            {layout.blocks.length > 0 ? (
              <LayoutGrid layout={layout} page={page} ctx={{ ...ctx, live, interactive: true }} />
            ) : (
              <p className="py-6 text-center text-sm text-fog">{t("No blocks yet. The page looks as it does now.")}</p>
            )}
            <div aria-hidden className="mt-8 flex gap-3 opacity-50">
              {[0, 1, 2].map((i) => (
                <span key={i} className="aspect-video flex-1 rounded-2xl bg-graphite" />
              ))}
            </div>
          </div>
        </div>
      </div>
      <Chat live={live} blerp={!blerpHidden} painted={chat} first={chatFirst} />
    </div>
  );
}

function Header({ channel, live, spotify }: { channel: EditableChannel; live: boolean; spotify: boolean }) {
  return (
    <div className="flex w-full items-center gap-4 px-1">
      <Avatar src={channel.avatarUrl} name={channel.name} size={live ? 52 : 84} live={live} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className={cn("font-display leading-tight font-semibold tracking-[-0.02em] text-paper", live ? "text-xl" : "text-3xl")}>
            {channel.name}
          </p>
          <PartnerBadge size="inline" />
          {live ? (
            <LivePill />
          ) : (
            <span className="rounded-[4px] bg-raised px-1.5 py-0.5 text-[0.625rem] font-bold tracking-[0.06em] text-fog">
              {t("OFFLINE")}
            </span>
          )}
        </div>
        {live && <p className="mt-1 truncate text-[0.8125rem] text-mist">{t("The title of your stream")}</p>}
        <span className="mt-1.5 flex flex-wrap items-center gap-1.5 empty:hidden">
          {live && <span className="rounded-full bg-signal-soft px-2 py-0.5 text-2xs font-medium text-signal">{t("Just Chatting")}</span>}
          {spotify && <NowPlaying slug={channel.slug} variant="pill" evenHidden />}
        </span>
      </div>
      {spotify && <NowPlaying slug={channel.slug} variant="vinyl" evenHidden />}
      {live && (
        <span className="inline-flex shrink-0 items-center gap-1.5 text-[0.9375rem] font-bold text-paper tabular">
          <User aria-hidden className="size-[18px] text-signal" />
          128
        </span>
      )}
    </div>
  );
}

function Chat({ live, blerp, painted, first }: { live: boolean; blerp: boolean; painted: Paint | undefined; first: boolean }) {
  const { style: colors, ...colorData } = painted ? paintProps(painted) : {};
  return (
    <aside
      inert
      {...colorData}
      style={{ ...colors, background: painted?.background }}
      className={cn(
        "w-64 shrink-0 flex-col rounded-2xl bg-graphite p-4 text-[0.8125rem] @min-[700px]/preview:flex @min-[1000px]/preview:w-80",
        first ? "mx-auto flex" : "hidden",
      )}
    >
      <h2 className="text-sm font-semibold text-paper">{t("Stream chat")}</h2>
      <ul className="flex flex-1 flex-col justify-end gap-2.5 py-4">
        {live &&
          CHAT.map(({ name, color, text }) => (
            <li key={name} className="text-mist">
              <b data-chat-name className="font-semibold" style={{ color }}>
                {name}
              </b>{" "}
              {t(text)}
            </li>
          ))}
      </ul>
      <p className="flex items-center justify-between rounded-xl bg-raised px-3 py-2.5 text-fog">
        {t("Send a message")}
        <SmilePlus aria-hidden className="size-4" />
      </p>
      {blerp && (
        <span className="mt-2 block w-[22px] overflow-hidden">
          <img src={blerpLogo} alt="" className="h-5 w-[76px] max-w-none" draggable={false} />
        </span>
      )}
    </aside>
  );
}

import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { openExternal } from "@/lib/open";
import { Check, Copy, Globe, Medal } from "lucide-react";
import { navigate } from "wouter/use-hash-location";
import { Avatar } from "@/components/Avatar";
import { TitleMarquee } from "@/components/TitleMarquee";
import { SOCIAL_NAMES, SocialIcon } from "@/components/SocialIcon";
import { kickChannelSlug } from "@/kick/channelLink";
import { clipQuery } from "@/features/channel/channelMediaQueries";
import { kickClipId } from "@/kick/unofficial/channelMedia";
import { hasPreview, knownLink, type KnownLink, type LinkPlatform } from "@/kick/knownLink";
import { getLinkPreview } from "@/kick/linkPreview";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { getChannelBySlug } from "@/kick/official/channels";
import { getUsers } from "@/kick/official/users";
import { useSession } from "@/features/auth/session";
import { useChatLinkTitles } from "./chatLinkPrefs";
import { call } from "@/lib/ipc";
import { t } from "@/i18n";
import { isMainWindow, openChannelInMainWindow, openClipWindow } from "@/app/openInApp";
import { requestRewind } from "@/features/player/playbackStats";
import { channelHref, channelKey, parseChannelKey } from "@/lib/channelKey";
import { KickMark } from "@/components/PlatformMark";
import { twitchKeyFromUrl, useTwitchChannel } from "@/platforms/twitch/channel";
import { isMedalClipId, medalClipIdFromUrl } from "@/platforms/medal/media";
import { getTwitchVideo, isTwitchClipId, twitchClipIdFromUrl, twitchVideoIdFromUrl } from "@/platforms/twitch/media";

/** Opens a channel (by channel key; a bare slug is Kick) inside the app, leaving the video's fullscreen, which would hide the page; from another window, in the main one. */
export function openChannelInApp(slug: string): void {
  if (!isMainWindow()) return void openChannelInMainWindow(slug);
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  // From the clip window: a recording, `<slug>/videos/<id>?t=<s>`, or the live stream rewound, `<slug>?rewind=<ms>`.
  if (slug.includes("/")) {
    const at = slug.indexOf("/");
    return navigate(channelHref(slug.slice(0, at)) + slug.slice(at));
  }
  const [key, rewind] = slug.split("?rewind=");
  if (rewind) requestRewind(key!, Number(rewind));
  slug = key!;
  const { platform, slug: name } = parseChannelKey(slug);
  navigate(channelHref(channelKey(platform, encodeURIComponent(name))));
}

/** Opens a Twitch past broadcast (`twitch.tv/videos/<id>`) in the app, once Twitch says whose it is; else on twitch.tv. */
export function openTwitchVideo(id: number, url: string): void {
  void getTwitchVideo(id)
    .then((video) => {
      if (!video) return void openExternal(url);
      const key = channelKey("twitch", video.login);
      if (!isMainWindow()) void openChannelInMainWindow(key, { video: id, at: null });
      else openChannelInApp(`${key}/videos/${id}`);
    })
    .catch(() => void openExternal(url));
}

/**
 * The frame of a link chip: the chip itself, a copy button that shows on hover, and the link's address as text only a selection
 * sees, so copying a message that holds the chip copies the original link.
 */
function ChipFrame({ url, hoverRing, children }: { url: string; hoverRing: string; children: ReactNode }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <span
      className={cn(
        "group/chip relative mx-0.5 -my-0.5 inline-flex max-w-[min(100%,22rem)] items-center rounded-md bg-raised align-middle ring-1 ring-white/[0.06] transition-[box-shadow,background-color] duration-150 hover:bg-hover",
        hoverRing,
      )}
    >
      <span className="select-none inline-flex min-w-0 items-center">{children}</span>
      <span className="sr-only">{url}</span>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void navigator.clipboard.writeText(url).then(
            () => setCopied(true),
            () => undefined,
          );
        }}
        title={copied ? t("Copied") : t("Copy link")}
        aria-label={t("Copy link")}
        className="absolute inset-y-0 right-0 flex w-6 items-center justify-center rounded-r-md bg-hover text-fog opacity-0 transition-[opacity,color] duration-150 group-hover/chip:opacity-100 hover:text-paper focus-visible:opacity-100"
      >
        {copied ? <Check className="size-3.5 text-signal" /> : <Copy className="size-3.5" />}
      </button>
    </span>
  );
}

/**
 * A link to a kick.com channel, in the text where the URL was, like an emote: Kick's mark, the name, and LIVE while they stream.
 * A click opens the channel here. Until the channel is known, and when there is none, `fallback` (the plain link) shows instead.
 */
export function ChannelChip({ slug, fallback }: { slug: string; fallback: React.ReactNode }) {
  const canQuery = useSession((s) => s.phase !== "booting" && s.phase !== "setup");
  // The same queries as the channel page, so a visited channel is already cached.
  const channel = useQuery({
    queryKey: ["channel", slug],
    queryFn: () => getChannelBySlug(slug),
    enabled: canQuery,
    staleTime: 60_000,
    retry: false,
  });
  const userId = channel.data?.userId;
  const user = useQuery({
    queryKey: ["user", userId],
    queryFn: async () => (await getUsers([userId as number]))[0] ?? null,
    enabled: userId !== undefined,
    staleTime: 10 * 60_000,
  });
  const data = channel.data;
  if (!data) return <>{fallback}</>;
  const name = user.data?.name ?? data.slug;
  const live = data.live;
  return (
    <ChipFrame url={`https://kick.com/${data.slug}`} hoverRing="hover:ring-signal-line">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          openChannelInApp(data.slug);
        }}
        data-tab-path={channelHref(data.slug)}
        title={t("Open {name}", { name: name })}
        className="inline-flex min-w-0 items-center gap-1.5 py-0.5 pr-1.5 pl-1.5 text-left"
      >
        <KickMark className="h-3.5 w-auto shrink-0" />
        {user.data?.avatarUrl && <Avatar src={user.data.avatarUrl} name={name} size={18} />}
        <span className="min-w-0 truncate text-xs font-semibold text-paper">{name}</span>
        {live && (
          <span
            data-decor-anim
            className="shrink-0 rounded-[3px] bg-alert px-1.5 py-px text-[0.625rem] leading-none font-bold tracking-wide text-white uppercase motion-safe:animate-[signal-pulse_1.4s_ease-in-out_infinite]"
            title={t("{v1} watching", { v1: formatViewers(live.viewers) })}
          >
            {t("Live")}
          </span>
        )}
      </button>
    </ChipFrame>
  );
}

/**
 * A link to a clip, in the text where the URL was: the site's mark and "Clip", then its title and channel once known. The clip itself
 * shows as a card under the message (ChatClips), which plays it here; a click on this chip opens the clip on its site.
 */
export function ClipChip({ id, url }: { id: string; url: string }) {
  // The same query as the card under the message, so the clip is fetched once.
  const clip = useQuery(clipQuery(id));
  const data = clip.data;
  const twitch = isTwitchClipId(id);
  const medal = isMedalClipId(id);
  return (
    <ChipFrame url={url} hoverRing={twitch || medal ? "hover:ring-white/20" : "hover:ring-signal-line"}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          // Outside the main window there is no room for the clip overlay: it gets a window of its own.
          if (!isMainWindow()) openClipWindow(id);
          else void openExternal(url);
        }}
        title={
          twitch
            ? data
              ? t("Open clip on Twitch: {title}", { title: data.title })
              : t("Open clip on Twitch")
            : medal
              ? data
                ? t("Open clip on Medal: {title}", { title: data.title })
                : t("Open clip on Medal")
              : data
                ? t("Open clip on kick.com: {title}", { title: data.title })
                : t("Open clip on kick.com")
        }
        className={cn("inline-flex min-w-0 items-center gap-1.5 py-0.5 pr-1.5 text-left", twitch || medal ? "pl-0.5" : "pl-1.5")}
      >
        {twitch ? <TwitchMark /> : medal ? <MedalMark /> : <KickMark className="h-3.5 w-auto shrink-0" />}
        <span className="min-w-0 text-xs font-semibold text-paper">
          <TitleMarquee>
            {data?.title ?? t("Clip")}
            {data?.channel && <span className="font-normal text-fog"> · {data.channel}</span>}
          </TitleMarquee>
        </span>
      </button>
    </ChipFrame>
  );
}

/** A medal for Medal.tv, the size of the other sites' marks in chips. */
function MedalMark() {
  return (
    <span className="flex size-[18px] shrink-0 items-center justify-center rounded-[5px] bg-[#ffb800] text-black">
      <Medal className="size-3" />
    </span>
  );
}

/** Twitch's mark in its colours, the size of the other sites' marks in chips. */
function TwitchMark() {
  return (
    <span className={cn("flex size-[18px] shrink-0 items-center justify-center rounded-[5px]", MARK.twitch)}>
      <SocialIcon platform="twitch" className="size-3" />
    </span>
  );
}

/**
 * A link to a twitch.tv channel, like a Kick channel's chip: Twitch's mark, the face and name, and LIVE while they stream (checked
 * again every minute). A click opens the channel here. Until the channel is known, and when there is none, `fallback` shows.
 */
export function TwitchChannelChip({ channel, url, fallback }: { channel: string; url: string; fallback: React.ReactNode }) {
  const login = parseChannelKey(channel).slug;
  // The same query as the channel's page, so a visited channel is already cached.
  const data = useTwitchChannel(login).data;
  if (!data) return <>{fallback}</>;
  const { identity, stream } = data;
  return (
    <ChipFrame url={url} hoverRing="hover:ring-white/20">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          openChannelInApp(channel);
        }}
        data-tab-path={channelHref(channel)}
        title={t("Open {name}", { name: identity.name })}
        className="inline-flex min-w-0 items-center gap-1.5 py-0.5 pr-1.5 pl-0.5 text-left"
      >
        <TwitchMark />
        {identity.avatarUrl && <Avatar src={identity.avatarUrl} name={identity.name} size={18} />}
        <span className="min-w-0 truncate text-xs font-semibold text-paper">{identity.name}</span>
        {stream && (
          <span
            data-decor-anim
            className="shrink-0 rounded-[3px] bg-alert px-1.5 py-px text-[0.625rem] leading-none font-bold tracking-wide text-white uppercase motion-safe:animate-[signal-pulse_1.4s_ease-in-out_infinite]"
            title={t("{v1} watching", { v1: formatViewers(stream.viewers) })}
          >
            {t("Live")}
          </span>
        )}
      </button>
    </ChipFrame>
  );
}

/** "rivercat.online/minecraft": a link without its scheme, "www.", query and trailing slash. */
function shortLink(url: string): { host: string; short: string } {
  try {
    const { hostname, pathname } = new URL(url);
    const host = hostname.replace(/^www\./, "");
    return { host, short: host + pathname.replace(/\/+$/, "") };
  } catch {
    return { host: url, short: url };
  }
}

/**
 * Any other https link, in the text where the URL was: a globe (the site's icon once known) and the address without its scheme. With the "Page titles in links"
 * setting on, the page's title follows once it is known, and the site's name stays beside it. A click opens the link in the browser.
 */
export function PageChip({ url }: { url: string }) {
  const titles = useChatLinkTitles();
  const page = useQuery({
    queryKey: ["page-info", url],
    queryFn: () => call<{ title: string | null; icon: string | null } | null>("page_info", { link: url }),
    enabled: titles,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
  });
  const [iconFailed, setIconFailed] = useState(false);
  const title = page.data?.title ?? null;
  const icon = iconFailed ? null : (page.data?.icon ?? null);
  const { host, short } = shortLink(url);
  return (
    <ChipFrame url={url} hoverRing="hover:ring-white/20">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          void openExternal(url);
        }}
        title={
          title
            ? `${title}
${url}`
            : url
        }
        className="inline-flex min-w-0 items-center gap-1.5 py-0.5 pr-1.5 pl-0.5 text-left"
      >
        <span className="flex size-[18px] shrink-0 items-center justify-center overflow-hidden rounded-[5px] bg-white/10 text-fog">
          {icon ? (
            <img src={icon} alt="" draggable={false} onError={() => setIconFailed(true)} className="size-full object-contain" />
          ) : (
            <Globe className="size-3" />
          )}
        </span>
        <span className="min-w-0 text-xs font-semibold text-paper">
          <TitleMarquee>
            {title ?? short}
            {title && <span className="font-normal text-fog"> · {host}</span>}
          </TitleMarquee>
        </span>
      </button>
    </ChipFrame>
  );
}

/** Each site's mark in its own colours. */
const MARK: Record<LinkPlatform, string> = {
  instagram: "bg-[linear-gradient(45deg,#feda75,#fa7e1e,#d62976,#962fbf,#4f5bd5)] text-white",
  youtube: "bg-[#ff0033] text-white",
  discord: "bg-[#5865f2] text-white",
  x: "bg-black text-white ring-1 ring-white/20",
  tiktok: "bg-black text-white ring-1 ring-white/20",
  facebook: "bg-[#1877f2] text-white",
  spotify: "bg-[#1db954] text-black",
  twitch: "bg-[#9146ff] text-white",
};

/**
 * A link to YouTube, Discord, Twitch, Spotify, X, TikTok or Instagram, in the text where the URL was: the site's mark and what the link is
 * (a handle, "Video", "Server invite"). Where the site can tell, the title follows once it is known (the video, the track with its artist).
 * A click opens the link in the browser.
 */
export function KnownLinkChip({ link, url }: { link: KnownLink; url: string }) {
  const preview = useQuery({
    queryKey: ["link-preview", url],
    queryFn: () => getLinkPreview(url),
    enabled: hasPreview(link),
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
  });
  const info = preview.data;
  return (
    <ChipFrame url={url} hoverRing="hover:ring-white/20">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const twitchVideo = twitchVideoIdFromUrl(url);
          if (twitchVideo !== null) openTwitchVideo(twitchVideo, url);
          else void openExternal(url);
        }}
        title={t("Open on {v1}: {v2}", {
          v1: SOCIAL_NAMES[link.platform],
          v2: info ? [info.title, info.by].filter(Boolean).join(" · ") : url,
        })}
        className="inline-flex min-w-0 items-center gap-1.5 py-0.5 pr-1.5 pl-0.5 text-left"
      >
        <span className={cn("flex size-[18px] shrink-0 items-center justify-center rounded-[5px]", MARK[link.platform])}>
          <SocialIcon platform={link.platform} className="size-3" />
        </span>
        <span className="min-w-0 text-xs font-semibold text-paper">
          <TitleMarquee>
            {info?.title ?? link.label}
            {info?.by && <span className="font-normal text-fog"> · {info.by}</span>}
          </TitleMarquee>
        </span>
      </button>
    </ChipFrame>
  );
}

/** The chip a link turns into (a Kick channel, a Kick, Twitch or Medal clip, or a YouTube, Discord, Twitch, Spotify, X, TikTok or Instagram link), or a plain page chip for any other https link. `fallback` is the plain link, shown until a channel is known. */
export function linkChip(url: string, fallback: React.ReactNode, key: string | number): React.ReactNode {
  const channel = kickChannelSlug(url);
  if (channel) return <ChannelChip key={key} slug={channel} fallback={fallback} />;
  const clip = kickClipId(url) ?? twitchClipIdFromUrl(url) ?? medalClipIdFromUrl(url);
  if (clip) return <ClipChip key={key} id={clip} url={url} />;
  const twitchChannel = twitchKeyFromUrl(url);
  if (twitchChannel) return <TwitchChannelChip key={key} channel={twitchChannel} url={url} fallback={fallback} />;
  const known = knownLink(url);
  if (known) return <KnownLinkChip key={key} link={known} url={url} />;
  if (url.startsWith("https://")) return <PageChip key={key} url={url} />;
  return null;
}

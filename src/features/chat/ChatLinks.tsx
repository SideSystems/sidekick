import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { twitchKeyFromUrl } from "@/platforms/twitch/channel";
import { medalClipIdFromUrl } from "@/platforms/medal/media";
import { twitchClipIdFromUrl } from "@/platforms/twitch/media";
import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { openExternal } from "@/lib/open";
import { Check, EyeOff, ExternalLink, ImageOff, ImagePlus, LoaderCircle, Maximize2, Play, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { clipQuery } from "@/features/channel/channelMediaQueries";
import { kickClipId, type ChannelClip } from "@/kick/unofficial/channelMedia";
import { ClipModal } from "@/features/channel/ClipModal";
import { uncoverPage } from "@/features/player/fullscreen";
import { duckLiveAudio } from "@/features/player/playbackStats";
import { VodPlayer } from "@/features/player/VodPlayer";
import { kickChannelSlug } from "@/kick/channelLink";
import { ChatVideo } from "./ChatVideo";
import { linkChip, openChannelInApp } from "./ChannelLinkCard";
import { isMainWindow, openClipWindow } from "@/app/openInApp";
import { ctrlvCode, imageUrlFor, kappalolId, tenorSlug } from "@/lib/imageLinks";
import { defaultName, linkForSource, savableKind, type SavableKind } from "@/features/sidepicker/savable";
import { reuploadDiscordImage } from "@/features/sidepicker/upload";
import type { PendingSave } from "@/features/sidepicker/pendingSave";
import { addPicture, useSidePicker } from "@/features/sidepicker/store";
import { useQuery } from "@tanstack/react-query";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { linkify } from "@/lib/linkify";
import type { MessagePart } from "@/kick/types";
import { useChatImagesMode } from "./chatLinkPrefs";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

const MAX_IMAGES = 2;

/** @name at the start or after whitespace; Kick usernames are letters, digits and underscores. */
const MENTION = /(^|\s)@([A-Za-z0-9_]{2,25})(?![A-Za-z0-9_])/g;

/** Plain text with its @mentions as chips; a click opens that user's card. */
function MentionText({
  text,
  me,
  onUserClick,
}: {
  text: string;
  me: string | null;
  onUserClick?(username: string, anchor: HTMLElement): void;
}) {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(MENTION)) {
    const [, lead = "", name = ""] = match;
    const at = match.index + lead.length;
    if (at > last) out.push(text.slice(last, at));
    const self = me !== null && name.toLowerCase() === me.toLowerCase();
    const chip = cn(
      "rounded-[4px] px-1 py-px font-semibold transition-colors",
      self ? "bg-signal/15 text-signal" : "bg-white/[0.07] text-paper",
      onUserClick && (self ? "hover:bg-signal/25" : "hover:bg-white/[0.14]"),
    );
    out.push(
      onUserClick ? (
        <button
          key={at}
          type="button"
          data-chat-user={name}
          className={chip}
          onClick={(e) => {
            e.stopPropagation();
            onUserClick(name, e.currentTarget);
          }}
        >
          @{name}
        </button>
      ) : (
        <span key={at} className={chip}>
          @{name}
        </span>
      ),
    );
    last = at + name.length + 1;
  }
  if (out.length === 0) return <>{text}</>;
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** Chat text with its links clickable (opened in the browser) and @mentions as chips. The URL itself is shown, never a label. */
export function ChatText({
  text,
  me = null,
  onUserClick,
}: {
  text: string;
  /** The viewer's username: mentions of them stand out. */
  me?: string | null;
  onUserClick?(username: string, anchor: HTMLElement): void;
}) {
  const parts = linkify(text);
  if (parts.length === 1 && parts[0]?.kind === "text") return <MentionText text={text} me={me} onUserClick={onUserClick} />;
  return (
    <>
      {parts.map((part, i) => {
        if (part.kind !== "link") return <MentionText key={i} text={part.text} me={me} onUserClick={onUserClick} />;
        const channel = kickChannelSlug(part.url) ?? twitchKeyFromUrl(part.url);
        const link = (
          <a
            key={i}
            href={part.url}
            title={part.url}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              // A kick.com or twitch.tv channel opens in the app.
              if (channel) openChannelInApp(channel);
              else void openExternal(part.url);
            }}
            className="break-all text-signal underline decoration-signal/30 underline-offset-2 transition-colors hover:decoration-signal"
          >
            {part.url.replace(/^mailto:/, "")}
          </a>
        );
        // A link to a channel, a clip or a well-known site becomes a chip in the text, like an emote; a channel's plain link shows until it is known.
        return linkChip(part.url, link, i) ?? link;
      })}
    </>
  );
}

interface ResolvedMedia {
  url: string;
  kind: "image" | "video";
}

/** ctrlv, kappalol and Tenor share pages resolve to their media natively (no CORS). Cached for the session. */
export function useMediaSource(source: string): ResolvedMedia | null | undefined {
  const code = source.startsWith("ctrlv:") ? source.slice("ctrlv:".length) : null;
  const slug = source.startsWith("tenor:") ? source.slice("tenor:".length) : null;
  const kappa = source.startsWith("kappalol:") ? source.slice("kappalol:".length) : null;
  const kind = code !== null ? "ctrlv" : slug !== null ? "tenor" : kappa !== null ? "kappalol" : null;
  const resolved = useQuery<ResolvedMedia | null>({
    queryKey: [kind, code ?? slug ?? kappa],
    queryFn: async () => {
      if (code !== null) {
        const url = await call<string | null>("resolve_ctrlv", { code });
        return url ? { url, kind: "image" } : null;
      }
      if (slug !== null) {
        const url = await call<string | null>("resolve_tenor", { slug });
        return url ? { url, kind: "image" } : null;
      }
      const media = await call<{ url: string; kind: "image" | "video" } | null>("resolve_kappalol", { id: kappa });
      return media ?? null;
    },
    enabled: kind !== null,
    staleTime: Infinity,
    gcTime: 5 * 60_000,
    retry: false,
  });
  if (kind === null) return { url: source, kind: "image" };
  return resolved.isError ? null : resolved.data;
}

/** Backwards-compatible helper returning an image URL (or null for videos/unresolved). */
export function useImageSource(source: string): string | null | undefined {
  const media = useMediaSource(source);
  if (media === undefined) return undefined;
  if (media === null || media.kind !== "image") return null;
  return media.url;
}

/** What shows for a link: a direct image URL, or "ctrlv:CODE" / "kappalol:ID" / "tenor:SLUG" to resolve natively; `null` when not embedded. */
export function imageSourceFor(link: string): string | null {
  const code = ctrlvCode(link);
  if (code) return `ctrlv:${code}`;
  const kappa = kappalolId(link);
  if (kappa) return `kappalol:${kappa}`;
  const slug = tenorSlug(link);
  return slug ? `tenor:${slug}` : imageUrlFor(link);
}

/** The first link in the text that shows as an image. */
export function firstImageLink(text: string): string | null {
  for (const piece of linkify(text)) if (piece.kind === "link" && imageSourceFor(piece.url)) return piece.url;
  return null;
}

/** Images to show for a message's links (known hosts only, at most two): URLs, or "ctrlv:CODE" to resolve. */
export function messageImages(parts: readonly MessagePart[]): string[] {
  const found: string[] = [];
  for (const part of parts) {
    if (part.type !== "text") continue;
    for (const piece of linkify(part.text)) {
      if (piece.kind !== "link") continue;
      const image = imageSourceFor(piece.url);
      if (image && !found.includes(image)) found.push(image);
      if (found.length === MAX_IMAGES) return found;
    }
  }
  return found;
}

const MAX_CLIPS = 2;

/** Ids of the Kick, Twitch and Medal clips a message links (at most two). */
export function messageClips(parts: readonly MessagePart[]): string[] {
  const found: string[] = [];
  for (const part of parts) {
    if (part.type !== "text") continue;
    for (const piece of linkify(part.text)) {
      const id = piece.kind === "link" ? (kickClipId(piece.url) ?? twitchClipIdFromUrl(piece.url) ?? medalClipIdFromUrl(piece.url)) : null;
      if (id && !found.includes(id)) found.push(id);
      if (found.length === MAX_CLIPS) return found;
    }
  }
  return found;
}

/** Clips linked in a message, as cards under its text. A click plays the clip here, in the app. */
export const ChatClips = memo(function ChatClips({ ids }: { ids: readonly string[] }) {
  const [open, setOpen] = useState<ChannelClip | null>(null);
  const openClip = (clip: ChannelClip) => {
    // A chat window (SideChat, the popped-out chat) is too small for the overlay: the clip plays in a window of its own.
    if (!isMainWindow()) return openClipWindow(clip.id);
    // The player overlay lives on the page: leave the video's fullscreen to show it.
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    setOpen(clip);
  };
  return (
    <span className="mt-1 flex flex-col gap-1.5">
      {ids.map((id) => (
        <ClipCard key={id} id={id} onOpen={openClip} />
      ))}
      {open && <ClipModal clip={open} onClose={() => setOpen(null)} />}
    </span>
  );
});

function ClipCard({ id, onOpen }: { id: string; onOpen(clip: ChannelClip): void }) {
  const clip = useQuery(clipQuery(id));
  const [thumbFailed, setThumbFailed] = useState(false);
  if (clip.isPending) return <span className="block h-[4.5rem] w-full max-w-80 animate-pulse rounded-lg bg-raised" aria-hidden />;
  const data = clip.data;
  if (!data) return null; // unknown or deleted clip: the link stays

  const byline = [data.creator && t("Clip by {creator}", { creator: data.creator }), data.channel].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      onClick={() => onOpen(data)}
      title={t("Play clip: {title}", { title: data.title })}
      className="group/clip flex w-full max-w-80 items-center gap-2.5 rounded-lg bg-raised p-1.5 text-left ring-1 ring-white/[0.06] transition-[box-shadow,background-color] duration-150 hover:bg-hover hover:ring-signal-line"
    >
      <span className="relative block aspect-video w-28 shrink-0 overflow-hidden rounded-md bg-black">
        {data.thumbnailUrl && !thumbFailed && (
          <img
            src={data.thumbnailUrl}
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setThumbFailed(true)}
            className="size-full object-cover transition-transform duration-200 ease-[var(--ease-out-quick)] group-hover/clip:scale-[1.04]"
          />
        )}
        <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-150 group-hover/clip:bg-black/35">
          <Play className="size-5 scale-90 fill-current text-paper opacity-0 transition-[opacity,scale] duration-150 group-hover/clip:scale-100 group-hover/clip:opacity-100" />
        </span>
        {data.durationSeconds > 0 && (
          <span className="absolute right-1 bottom-1 rounded bg-black/75 px-1 font-mono text-[0.625rem] text-paper tabular">
            {formatDuration(data.durationSeconds)}
          </span>
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 text-xs font-semibold text-paper">{data.title}</span>
        {byline && <span className="mt-0.5 block truncate text-2xs text-fog">{byline}</span>}
      </span>
    </button>
  );
}

/**
 * Opened from the chat over a fullscreen video. A dialog cannot be seen there, so fullscreen ends, and that chat goes with it:
 * the viewer is kept here instead.
 */
const useOverlayMedia = create<{ media: ResolvedMedia | null }>(() => ({ media: null }));

export function OverlayMediaLightbox() {
  const media = useOverlayMedia((s) => s.media);
  if (!media) return null;
  return <ImageLightbox url={media.url} kind={media.kind} onClose={() => useOverlayMedia.setState({ media: null })} />;
}

/**
 * Images linked in a message, under its text. Depending on the setting they
 * show at once, stay blurred until hovered (for surprises nobody asked for),
 * or aren't shown. A click opens the full size.
 */
export const ChatImages = memo(function ChatImages({ urls }: { urls: readonly string[] }) {
  const mode = useChatImagesMode();
  const [open, setOpen] = useState<ResolvedMedia | null>(null);
  if (mode === "off" || urls.length === 0) return null;
  const openMedia = (media: ResolvedMedia) => {
    // macOS has no element fullscreen; useVideoFullscreen marks the player instead.
    if (!isMainWindow() || !(document.fullscreenElement ?? document.querySelector("[data-native-fullscreen]"))) return setOpen(media);
    useOverlayMedia.setState({ media });
    void uncoverPage();
  };
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {urls.map((url) => (
        <ChatImage key={url} source={url} blur={mode === "blur"} onOpen={openMedia} />
      ))}
      {open && <ImageLightbox url={open.url} kind={open.kind} onClose={() => setOpen(null)} />}
    </span>
  );
});

function ChatImage({ source, blur, onOpen }: { source: string; blur: boolean; onOpen(media: ResolvedMedia): void }) {
  const media = useMediaSource(source);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (failed || media === null) return null;
  if (media === undefined) return <span className="block h-32 w-48 animate-pulse rounded-lg bg-raised" aria-hidden />;
  const link = linkForSource(source);
  const kind = savableKind(link);
  if (media.kind === "video") {
    return (
      <ChatVideo url={media.url} blur={blur} onEnlarge={() => onOpen(media)} onFailed={() => setFailed(true)}>
        {kind && <SaveChatImage link={link} kind={kind} />}
      </ChatVideo>
    );
  }
  const url = media.url;
  return (
    <span className="group/save relative inline-flex max-w-full">
      <button
        type="button"
        onClick={() => onOpen(media)}
        title={t("Open image")}
        className={cn(
          "group/img relative block max-w-full overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.06] transition-shadow hover:ring-signal-line",
          !loaded && "h-32 w-48",
        )}
      >
        <img
          src={url}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          className={cn(
            "block max-h-56 max-w-full object-contain transition-[filter] duration-200",
            blur && "blur-xl group-hover/img:blur-none group-focus-visible/img:blur-none",
          )}
        />
        {blur && loaded && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5 bg-black/30 text-2xs font-semibold text-paper transition-opacity duration-200 group-hover/img:opacity-0">
            <EyeOff className="size-3.5" />
            {t("Hover to reveal")}
          </span>
        )}
      </button>
      {kind && loaded && <SaveChatImage link={link} kind={kind} />}
    </span>
  );
}

/** Keeps a picture someone posted in chat: a button over its corner that appears on hover. */
function SaveChatImage({ link, kind }: { link: string; kind: SavableKind }) {
  const saved = useSidePicker((state) => state.pictures.some((picture) => picture.url === link));
  const [state, setState] = useState<"idle" | "busy" | "done" | "failed">("idle");
  const done = saved || state === "done";
  const save = async () => {
    if (done || state === "busy") return;
    setState("busy");
    try {
      // A Discord link expires, so the uploaded copy is what gets kept.
      addPicture(kind === "discord-image" ? await reuploadDiscordImage(link) : link, defaultName(link));
      setState("done");
    } catch {
      setState("failed");
    }
  };
  const title = done ? t("Already in your SidePicker.") : state === "failed" ? t("Could not save to SidePicker.") : t("Save to SidePicker");
  return (
    <button
      type="button"
      onClick={() => void save()}
      title={title}
      aria-label={title}
      className={cn(
        "absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-md bg-black/70 text-paper opacity-0 transition-[opacity,background-color] duration-150 group-focus-within/save:opacity-100 group-hover/save:opacity-100 hover:bg-black/85",
        done ? "cursor-default text-signal" : "cursor-pointer",
        state === "failed" && "text-alert",
      )}
    >
      {state === "busy" ? (
        <LoaderCircle className="size-4 animate-spin" />
      ) : done ? (
        <Check className="size-4" />
      ) : (
        <ImagePlus className="size-4" />
      )}
    </button>
  );
}

/** A linked video in the app's own player, over the page; the stream is quiet meanwhile. */
function LightboxPlayer({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => duckLiveAudio(), []);
  // The keys go to the player at once instead of the field the viewer was opened from.
  useEffect(() => box.current?.querySelector<HTMLElement>("[tabindex]")?.focus({ preventScroll: true }), []);
  return (
    <div
      ref={box}
      className="aspect-video w-[min(1100px,100%,calc((100vh-150px)*16/9))] overflow-hidden rounded-2xl ring-1 ring-white/[0.08] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
    >
      <VodPlayer src={url} title={t("Video")} ownSound />
    </div>
  );
}

export function ImageLightbox({ url, kind = "image", onClose }: { url: string; kind?: "image" | "video"; onClose(): void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.fullscreenElement && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={kind === "video" ? t("Video") : t("Image")}
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/80 p-8 motion-safe:animate-[fade-in_150ms_ease-out]"
    >
      {kind === "video" && isMainWindow() ? (
        <LightboxPlayer url={url} />
      ) : kind === "video" ? (
        <video
          src={url}
          controls
          autoPlay
          playsInline
          className="max-h-[80vh] max-w-full rounded-xl bg-black object-contain shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
        />
      ) : (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          className="max-h-[80vh] max-w-full rounded-xl object-contain shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
        />
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void openExternal(url)}
          className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${KEY_BASE} ${KEY_NEUTRAL}`}
        >
          <ExternalLink className="size-3.5" />
          {t("Open in browser")}
        </button>
        <button
          type="button"
          onClick={onClose}
          className={`flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${KEY_BASE} ${KEY_NEUTRAL}`}
        >
          <X className="size-3.5" />
          {t("Close")}
        </button>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Above the message box while the draft links an image: what chat will show.
 * × hides it for that link.
 */
export function ComposerImagePreview({ draft, onSaveChange }: { draft: string; onSaveChange(save: PendingSave | null): void }) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const link = firstImageLink(draft);
  const source = link ? imageSourceFor(link) : null;
  const kind = link ? savableKind(link) : null;
  const saved = useSidePicker((state) => link !== null && state.pictures.some((picture) => picture.url === link));
  if (!link || !source || source === dismissed) return null;
  return (
    <PreviewCard
      key={source}
      source={source}
      onDismiss={() => setDismissed(source)}
      footer={
        kind &&
        (saved ? (
          <p className="text-2xs font-semibold text-fog">{t("Already in your SidePicker.")}</p>
        ) : (
          <SaveToSidePicker key={link} link={link} kind={kind} onChange={onSaveChange} />
        ))
      }
    />
  );
}

/** The "Save to SidePicker" checkbox and name under the preview; reports what to save (or nothing) while it is shown. */
function SaveToSidePicker({ link, kind, onChange }: { link: string; kind: SavableKind; onChange(save: PendingSave | null): void }) {
  const [ticked, setTicked] = useState(() => useSettings.getState().saveToSidePicker);
  const [name, setName] = useState("");
  const fallback = defaultName(link);
  useEffect(() => {
    onChange(ticked ? { link, name: name.trim() || fallback, kind } : null);
    return () => onChange(null);
  }, [ticked, name, link, kind, fallback, onChange]);
  return (
    <div className="flex w-full flex-col gap-1.5">
      <label className="flex cursor-pointer items-center gap-1.5 text-2xs font-semibold text-paper">
        <input
          type="checkbox"
          checked={ticked}
          onChange={(e) => {
            setTicked(e.target.checked);
            updateSettings({ saveToSidePicker: e.target.checked });
          }}
          className="accent-signal"
        />
        {t("Save to SidePicker")}
      </label>
      {/* Always there, hidden until ticked: the card keeps its height instead of jumping when the name field appears. */}
      <input
        disabled={!ticked}
        tabIndex={ticked ? 0 : -1}
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder={fallback}
        maxLength={60}
        aria-label={t("Name")}
        className={cn(
          "h-9 w-full rounded-lg bg-raised px-3 text-[0.8125rem] text-paper outline-none ring-1 ring-white/[0.06] placeholder:text-fog focus:ring-signal-line",
          !ticked && "invisible",
        )}
      />
    </div>
  );
}

function PreviewCard({ source, onDismiss, footer }: { source: string; onDismiss(): void; footer?: ReactNode }) {
  const media = useMediaSource(source);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const broken = media === null || failed;
  const isVideo = media?.kind === "video";
  return (
    <div className="mb-2 flex items-start gap-3 rounded-xl bg-graphite p-2.5 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]">
      <button
        type="button"
        disabled={!media || broken}
        onClick={() => setOpen(true)}
        title={isVideo ? t("Play video") : t("Enlarge image")}
        className="group/zoom relative flex h-24 w-32 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-lg bg-black/30 disabled:cursor-default"
      >
        {media === undefined ? (
          <span className="size-full animate-pulse bg-raised" aria-hidden />
        ) : broken ? (
          <ImageOff className="size-6 text-fog" aria-hidden />
        ) : isVideo ? (
          <video src={media.url} muted loop autoPlay playsInline onError={() => setFailed(true)} className="size-full object-contain" />
        ) : (
          <img
            src={media.url}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="size-full object-contain transition-transform duration-200 ease-[var(--ease-out-quick)] group-enabled/zoom:group-hover/zoom:scale-[1.04]"
          />
        )}
        {media && !broken && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition-[opacity,background-color] duration-150 group-hover/zoom:bg-black/40 group-hover/zoom:opacity-100">
            <Maximize2 className="size-5 text-paper" aria-hidden />
          </span>
        )}
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-paper">{isVideo ? t("Video preview") : t("Image preview")}</p>
            <p className="text-2xs leading-snug text-fog">
              {broken
                ? t("This link has no image to show.")
                : isVideo
                  ? t("Chat will show this video with your message.")
                  : t("Chat will show this image with your message.")}
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t("Hide preview")}
            className="-mt-0.5 -mr-0.5 rounded p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
          >
            <X className="size-3.5" />
          </button>
        </div>
        {footer}
      </div>
      {open && media && <ImageLightbox url={media.url} kind={media.kind} onClose={() => setOpen(false)} />}
    </div>
  );
}

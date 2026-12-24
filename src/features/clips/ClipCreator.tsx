import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check } from "@/components/animate-ui/icons/check";
import { Copy } from "@/components/animate-ui/icons/copy";
import { Pause } from "@/components/animate-ui/icons/pause";
import { Play } from "@/components/animate-ui/icons/play";
import { RotateCw } from "@/components/animate-ui/icons/rotate-cw";
import { X } from "@/components/animate-ui/icons/x";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { describeError, toKickError } from "@/kick/errors";
import {
  CLIP_MIN_S,
  CLIP_TITLE_MAX,
  clampRange,
  bufferStart,
  finishClip,
  getLiveVod,
  getRecordingVod,
  insideSegments,
  snapRange,
  startClip,
  type CreatedClip,
  type TempClip,
} from "@/kick/unofficial/clipCreate";
import { kickSessionPossible, noKickSessionOnLinuxHint } from "@/features/auth/kickSession";
import { setMediaSound } from "@/features/player/audioEnhancer";
import type { MediaPlayer } from "@/features/player/mediaPlayer";
import { MediaView } from "@/features/player/MediaView";
import { usePlaybackStats } from "@/features/player/playbackStats";
import { overlayHoleClip } from "@/features/player/videoHole";
import { useSettings } from "@/features/settings/settings";
import { closeClipCreator, useClipCreator, type ClipSource } from "./clipEditorStore";
import { loadClipEdges, smoothTime } from "./clipPreview";
import { ClipRangeBar } from "./ClipRangeBar";
import { RecordingBar } from "./RecordingBar";
import { StreamSoundButton } from "./StreamSoundButton";
import { t } from "@/i18n";

const DEFAULT_CLIP_S = 30;

const nothing = () => undefined;

type Phase =
  | { kind: "loading" }
  | { kind: "editing"; clip: TempClip }
  | { kind: "saving"; clip: TempClip }
  | { kind: "done"; created: CreatedClip }
  | { kind: "error"; message: string; clip: TempClip | null };

function failure(error: unknown): string {
  const e = toKickError(error);
  if (e.kind === "rate_limited") return t("You're making clips too fast. Wait a moment and try again.");
  if (e.kind === "web_session_required" || e.kind === "unauthorized")
    return kickSessionPossible() ? t("Sign in to kick.com to make clips.") : noKickSessionOnLinuxHint();
  return describeError(e);
}

/** Mounted once: the clip editor opens over the app when the player's Clip button is pressed. */
export function ClipCreator() {
  const slug = useClipCreator((s) => s.slug);
  const source = useClipCreator((s) => s.source);
  return slug ? <Editor key={slug} slug={slug} source={source} /> : null;
}

function Editor({ slug, source }: { slug: string; source: ClipSource }) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [title, setTitle] = useState("");
  const [range, setRange] = useState({ start: 0, duration: DEFAULT_CLIP_S });
  const [total, setTotal] = useState(0);
  /** Edges of Kick's ~4 s segments in the preview (known once its playlist loads); empty until then. */
  const [edges, setEdges] = useState<number[]>([]);
  const snap = useMemo(
    () => (edges.length > 1 ? (start: number, end: number, adjust: "start" | "end") => snapRange(edges, start, end, adjust) : undefined),
    [edges],
  );
  const [playing, setPlaying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  /** For a recording: the moment the buffer is built around; the recording bar moves it. */
  const [at, setAt] = useState(source.kind === "live" ? 0 : source.at);
  const [media, setMedia] = useState<MediaPlayer | null>(null);
  const [inMpv, setInMpv] = useState(false);
  const [withoutMpv, setWithoutMpv] = useState(false);
  const busy = phase.kind === "loading" || phase.kind === "saving";

  const editing = phase.kind === "editing" || phase.kind === "saving";
  const close = useCallback(() => closeClipCreator(), []);

  // Ask Kick for the temporary clip: the last 3 minutes of the stream, or of a recording the 3 minutes around the moment watched.
  useEffect(() => {
    let cancelled = false;
    setPhase({ kind: "loading" });
    setEdges([]);
    void (async () => {
      try {
        const vod = source.kind === "recording" ? await getRecordingVod(slug, source.startedAt) : await getLiveVod(slug);
        const from = source.kind === "live" ? undefined : bufferStart(at);
        const clip = await startClip(vod.vodId, from);
        if (cancelled) return;
        // From a recording the selection starts at the moment watched; live it is the last seconds.
        const start = source.kind === "live" || from === undefined ? clip.durationSeconds - DEFAULT_CLIP_S : at - from;
        const initial = clampRange(start, DEFAULT_CLIP_S, clip.durationSeconds);
        setTotal(clip.durationSeconds);
        setRange(initial);
        setPhase({ kind: "editing", clip });
      } catch (error) {
        if (!cancelled) setPhase({ kind: "error", message: failure(error), clip: null });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [slug, source, at, attempt]);

  // Kept while another part loads: the player goes only when the next one is there.
  const loadedUrl = phase.kind === "editing" || phase.kind === "saving" ? phase.clip.previewUrl : null;
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  if (loadedUrl && loadedUrl !== previewUrl) {
    setPreviewUrl(loadedUrl);
    setWithoutMpv(false);
  }
  useEffect(() => {
    if (!loadedUrl) return;
    let cancelled = false;
    // Without them the range moves freely; Kick still cuts whole segments.
    loadClipEdges(loadedUrl).then(
      (bounds) => {
        if (cancelled) return;
        setEdges(bounds);
        setTotal(bounds[bounds.length - 1]!);
        setRange((r) => snapRange(bounds, r.start, r.start + r.duration, "end"));
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, [loadedUrl]);
  const onFailed = () => {
    // What mpv can't open, hls.js may.
    if (inMpv) setWithoutMpv(true);
    else setPhase((p) => (p.kind === "editing" ? { kind: "error", message: t("The preview couldn't load."), clip: p.clip } : p));
  };

  useEffect(() => {
    if (!media) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    setPlaying(!media.paused);
    media.addEventListener("play", onPlay);
    media.addEventListener("pause", onPause);
    return () => {
      media.removeEventListener("play", onPlay);
      media.removeEventListener("pause", onPause);
    };
  }, [media]);

  // The next part waits for the viewer, as this one did.
  useEffect(() => {
    if (!editing) media?.pause();
  }, [editing, media]);

  const volume = useSettings((s) => s.volume);
  const muted = useSettings((s) => s.muted);
  const silenced = usePlaybackStats((s) => s.silenced);
  useEffect(() => {
    if (media) setMediaSound(media, { volume, muted: muted || silenced });
  }, [media, volume, muted, silenced]);

  const time = useRef<{ read(): number; stop(): void } | null>(null);
  useEffect(() => {
    if (!media) return;
    const smooth = smoothTime(media);
    time.current = smooth;
    return () => {
      smooth.stop();
      time.current = null;
    };
  }, [media]);
  const getTime = useCallback(() => time.current?.read() ?? 0, []);
  const seek = useCallback(
    (to: number) => {
      if (media) media.currentTime = to;
    },
    [media],
  );
  const togglePlay = useCallback(() => {
    if (!media) return;
    if (media.paused) void media.play().catch(() => undefined);
    else media.pause();
  }, [media]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "Escape" && !busy) close();
      if (event.key === " " && editing) {
        event.preventDefault();
        togglePlay();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, close, editing, togglePlay]);

  const publish = async () => {
    if (phase.kind !== "editing" || title.trim().length === 0) return;
    const clip = phase.clip;
    media?.pause();
    setPhase({ kind: "saving", clip });
    try {
      const created = await finishClip(clip.id, title, snap ? insideSegments(range) : range);
      setPhase({ kind: "done", created });
    } catch (error) {
      setPhase({ kind: "error", message: failure(error), clip });
    }
  };

  const link = phase.kind === "done" ? `https://kick.com/${slug}/clips/${phase.created.id}` : null;
  const copy = () => {
    if (!link) return;
    void navigator.clipboard.writeText(link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={t("Create clip")}
      onPointerDown={(e) => e.target === e.currentTarget && !busy && close()}
      // mpv draws the preview under the page: the grounds are layers cut around it, and nothing on the way to it moves (videoHole.ts).
      data-hole-path
      data-hole-still
      className="fixed inset-0 z-50 flex items-center justify-center p-8 motion-safe:animate-[page-in_150ms_var(--ease-out-quick)]"
    >
      <div ref={overlayHoleClip} aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-black/75" />
      <div
        data-hole-path
        data-hole-still
        className="relative isolate flex w-[min(900px,100%,calc((100vh-300px)*16/9))] min-w-[min(480px,100%)] flex-col gap-3 rounded-2xl p-4 ring-1 ring-white/[0.08] motion-safe:animate-[pop-in_150ms_var(--ease-out-quick)]"
      >
        <div ref={overlayHoleClip} aria-hidden className="pointer-events-none absolute inset-0 -z-10 rounded-2xl bg-graphite" />
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[0.9375rem] font-semibold text-paper">
            {t("Clip ·")} {slug}
          </p>
          <StreamSoundButton setting="clipCreateStreamSound" />
          <Button variant="ghost" className="w-9 px-0" aria-label={t("Close")} title={t("Close (Esc)")} disabled={busy} onClick={close}>
            <X animateOnHover animateOnTap className="size-4" />
          </Button>
        </div>

        {(editing || phase.kind === "loading") && (
          <>
            {/* The video stays put while another part loads: it blurs under a spinner instead of the layout jumping. */}
            <div data-hole-path className="relative aspect-video overflow-hidden rounded-xl bg-black">
              <div
                data-hole-still
                className={cn(
                  "size-full transition-[filter,opacity,scale] duration-300 ease-out-quick",
                  !editing && "scale-[1.02] opacity-40 blur-md",
                )}
              >
                {previewUrl && (
                  <MediaView
                    src={previewUrl}
                    startAt={range.start}
                    native={!withoutMpv}
                    autoplay={false}
                    level={2}
                    loop={{ startS: range.start, endS: range.start + range.duration }}
                    fit="fit"
                    shown={editing}
                    onMedia={(next, video) => {
                      setMedia(next);
                      setInMpv(next !== null && video === null);
                    }}
                    onQualities={nothing}
                    onLevel={nothing}
                    onFailed={onFailed}
                    onClick={togglePlay}
                  />
                )}
              </div>
              {/* mpv's picture is hidden meanwhile, and this box see-through while another player shows. */}
              {inMpv && !editing && <div aria-hidden className="absolute inset-0 bg-black" />}
              <div
                aria-hidden={editing}
                className={cn(
                  "pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 transition-opacity duration-200 ease-out-quick",
                  editing ? "opacity-0" : "opacity-100",
                )}
              >
                <span className="size-8 animate-spin rounded-full border-2 border-white/15 border-t-white/80" />
                <span className="text-xs text-mist">
                  {source.kind === "live" ? t("Saving the last 3 minutes of the stream…") : t("Saving 3 minutes around this moment…")}
                </span>
              </div>
              <button
                type="button"
                onClick={togglePlay}
                disabled={!editing}
                aria-label={playing ? t("Pause") : t("Play")}
                className="absolute bottom-3 left-3 flex size-9 items-center justify-center rounded-lg bg-black/60 text-paper transition-[background-color,opacity,scale] duration-150 hover:bg-black/80 active:scale-[0.94] disabled:opacity-0"
              >
                {playing ? (
                  <Pause animateOnHover animateOnTap className="size-[18px] fill-current" />
                ) : (
                  <Play animateOnHover animateOnTap className="size-[18px] fill-current" />
                )}
              </button>
            </div>
            <div className="flex flex-col">
              {source.kind !== "live" && <RecordingBar duration={Math.max(source.duration, at)} at={at} onPick={setAt} />}
              {/* Kept (dimmed) while the next part loads, so the editor holds its shape. */}
              <div className={cn("transition-opacity duration-200 ease-out-quick", !editing && "pointer-events-none opacity-40")}>
                {total > 0 ? (
                  <ClipRangeBar
                    total={total}
                    start={range.start}
                    duration={range.duration}
                    getTime={getTime}
                    onChange={setRange}
                    onSeek={seek}
                    snap={snap}
                    offset={source.kind === "live" ? undefined : bufferStart(at)}
                  />
                ) : (
                  <div className="h-[106px] animate-pulse rounded-lg bg-raised/60" />
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, CLIP_TITLE_MAX))}
                onKeyDown={(e) => e.key === "Enter" && void publish()}
                placeholder={t("Add a title for your clip")}
                aria-label={t("Clip title")}
                maxLength={CLIP_TITLE_MAX}
                disabled={!editing || phase.kind === "saving"}
                className="h-9 min-w-0 flex-1 rounded-md border border-seam bg-raised px-3 text-[0.8125rem] text-paper outline-none placeholder:text-fog focus:border-signal"
              />
              <Button
                variant="primary"
                disabled={!editing || phase.kind === "saving" || title.trim().length === 0 || range.duration < CLIP_MIN_S}
                onClick={() => void publish()}
              >
                {phase.kind === "saving" ? t("Publishing…") : t("Publish clip")}
              </Button>
            </div>
            <div className="flex flex-col gap-0.5 text-2xs text-fog">
              <p>
                {t("The clip becomes public on")} {slug}
                {t("'s channel.")} {CLIP_MIN_S}–180 s.
              </p>
              <p>
                {t("Kick cuts clips in whole ~4 s segments, so the selection snaps to them and lengths come out as multiples of 4.17 s.")}
              </p>
            </div>
          </>
        )}

        {phase.kind === "done" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3 rounded-xl bg-raised p-3">
              {phase.created.thumbnailUrl && <img src={phase.created.thumbnailUrl} alt="" className="h-16 rounded-md" />}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[0.9375rem] font-semibold text-paper">{phase.created.title}</p>
                <p className="text-xs text-mist">
                  {t("Clip published ·")} {phase.created.durationSeconds} s
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button onClick={copy}>
                {copied ? (
                  <Check animateOnHover animateOnTap className="size-4" />
                ) : (
                  <Copy animateOnHover animateOnTap className="size-4" />
                )}
                {copied ? t("Copied") : t("Copy link")}
              </Button>
              <Button variant="primary" onClick={close}>
                {t("Done")}
              </Button>
            </div>
          </div>
        )}

        {phase.kind === "error" && (
          <div className="flex flex-col items-center gap-3 rounded-xl bg-black/40 p-8 text-center">
            <p className="text-[0.8125rem] text-paper">{phase.message}</p>
            <Button
              onClick={() => {
                if (phase.clip) {
                  setPhase({ kind: "editing", clip: phase.clip });
                } else {
                  setAttempt((n) => n + 1);
                }
              }}
            >
              <RotateCw animateOnHover animateOnTap className="size-4" />
              {t("Try again")}
            </Button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { call } from "@/lib/ipc";
import { ChevronLeft, ImageOff, Maximize2, Pencil, Play, Plus, Search, Star, Trash2 } from "lucide-react";
import { useInView } from "@/features/emotes/inView";
import { usePanelPosition } from "@/features/emotes/EmotePicker";
import { ImageLightbox, imageSourceFor, useMediaSource } from "@/features/chat/ChatLinks";
import { KEY_BASE, KEY_NEUTRAL, KEY_ON, KEY_PRIMARY } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { gridPreview } from "@/lib/imageLinks";
import { nativeClipboardImage, pastedMedia } from "@/lib/pastedMedia";
import { useNow } from "@/components/useNow";
import { t, tn } from "@/i18n";
import { addPicture, removePicture, renamePicture, searchPictures, toggleFavorite, useSidePicker, type SavedPicture } from "./store";
import { defaultName, savableKind } from "./savable";
import { moveCtrlvPictures, onCtrlv, useCtrlvMove } from "./moveCtrlv";
import { tileRatio } from "./tileRatio";
import { reuploadDiscordImage, uploadClipboardImage } from "./upload";
import { countPicture } from "@/features/wrapped/activity";

/** Tiles added at a time: every one asks its site for the picture, so hundreds at once would stall the app. */
const PAGE = 30;

/**
 * The pictures and GIFs the user chose to keep ("Save to SidePicker" under the composer's image preview): search by name,
 * favourites first, rename, remove. A click puts the link into the message.
 */
export function SidePicker({ onPick, onClose }: { onPick(url: string): void; onClose(): void }) {
  const pictures = useSidePicker((s) => s.pictures);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState(false);
  const [inFolder, setInFolder] = useState(false);
  const [online, setOnline] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const searchLabel = online ? t("Search GIFs") : t("Search your pictures");
  const deferredQuery = useDeferredValue(query);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const box = usePanelPosition(anchorRef);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element;
      // The picture viewer is a modal on the page, not part of the panel: clicking it must not close the panel under it.
      if (!rootRef.current?.contains(target) && !target.closest("[data-sidepicker-toggle], [aria-modal]")) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("[aria-modal]")) onClose();
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const found = useMemo(() => searchPictures(pictures, deferredQuery), [pictures, deferredQuery]);
  const searching = deferredQuery.trim() !== "";
  const favorites = searching ? [] : found.filter((p) => p.favorite);
  // Like Discord: the favourites also have a folder, the first tile of the list. Every picture stays in the list itself.
  const folderOpen = inFolder && favorites.length > 0;

  const openFolder = (open: boolean) => {
    setInFolder(open);
    setLimit(PAGE);
  };

  // One function for the life of the panel, so typing in the search doesn't render every tile again.
  const done = useRef({ onPick, onClose });
  done.current = { onPick, onClose };
  const pick = useCallback((url: string) => {
    countPicture(url);
    done.current.onPick(url);
    done.current.onClose();
  }, []);

  // The last tile of the list asks for a new picture, so adding doesn't hinge on the small + by the search.
  const addTile = (
    <button
      type="button"
      onClick={() => setAdding(true)}
      className="flex size-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-seam-strong text-fog transition-colors hover:border-signal-line hover:text-paper"
    >
      <Plus className="size-6" />
      <span className="px-1 text-center text-2xs font-semibold">{t("Add Image/GIF")}</span>
    </button>
  );

  const grid = (list: SavedPicture[], withAdd = false, lead?: ReactNode) => (
    <>
      <Columns lead={lead}>
        {[
          ...list.slice(0, limit).map((picture) => <Tile key={picture.id} picture={picture} onPick={pick} />),
          ...(withAdd && list.length <= limit
            ? [
                <div key="add" className="aspect-square">
                  {addTile}
                </div>,
              ]
            : []),
        ]}
      </Columns>
      {/* A new sentinel for every batch: one that is still in view after a batch would not report again. */}
      {list.length > limit && <LoadMoreSentinel key={limit} onVisible={() => setLimit(limit + PAGE)} busy={false} />}
    </>
  );

  return (
    <>
      <span ref={anchorRef} aria-hidden className="pointer-events-none absolute inset-0" />
      {box &&
        createPortal(
          <div
            ref={rootRef}
            role="dialog"
            aria-label={t("SidePicker")}
            data-escape-layer
            style={{ right: box.right, bottom: box.bottom, width: box.width, height: box.height }}
            className="fixed z-50 flex origin-bottom-right flex-col overflow-hidden rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_160ms_var(--ease-out-quick)]"
          >
            <div className="flex items-center gap-1.5 px-2.5 pt-2.5 pb-2">
              <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-lg bg-raised px-3 ring-1 ring-white/[0.04] transition-shadow focus-within:ring-signal-line">
                <Search className="size-4 shrink-0 text-fog" />
                <input
                  autoFocus
                  value={query}
                  spellCheck={false}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setLimit(PAGE);
                  }}
                  onKeyDown={(e) => {
                    const first = online ? undefined : found[0];
                    if (e.key === "Enter" && first) {
                      e.preventDefault();
                      pick(first.url);
                    }
                  }}
                  placeholder={searchLabel}
                  aria-label={searchLabel}
                  className="min-w-0 flex-1 bg-transparent text-[0.8125rem] text-paper outline-none placeholder:text-fog"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  setOnline((on) => !on);
                  setLimit(PAGE);
                }}
                aria-pressed={online}
                title={t("Search GIFs")}
                className={cn("h-10 shrink-0 rounded-lg px-2.5 text-xs font-bold", KEY_BASE, online ? KEY_ON : KEY_NEUTRAL)}
              >
                GIF
              </button>
              <button
                type="button"
                onClick={() => setAdding((open) => !open)}
                aria-label={t("Add a picture")}
                aria-expanded={adding}
                title={t("Add a picture")}
                className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg", KEY_BASE, adding ? KEY_ON : KEY_NEUTRAL)}
              >
                <Plus className="size-4" strokeWidth={2.5} />
              </button>
            </div>
            {adding && !online && <AddRow onDone={() => setAdding(false)} />}
            {!online && <CtrlvMoveBar />}
            <div className="min-h-0 flex-1 overflow-y-auto pb-1">
              {online ? (
                <GifGrid query={deferredQuery} onPick={pick} />
              ) : pictures.length === 0 ? (
                <>
                  <p className="mx-3 mt-2 mb-2 rounded-lg bg-raised p-3 text-center text-xs leading-relaxed text-fog">
                    {t("Nothing saved yet. Paste an image or GIF link, tick “Save to SidePicker” in the preview and send it.")}
                  </p>
                  {grid([], true)}
                </>
              ) : found.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-fog">{t("No pictures match.")}</p>
              ) : folderOpen ? (
                <>
                  <button
                    type="button"
                    onClick={() => openFolder(false)}
                    className="mx-3 mt-1 flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-mist transition-colors hover:bg-hover hover:text-paper"
                  >
                    <ChevronLeft className="size-4" />
                    {t("Favourites")}
                  </button>
                  {grid(favorites)}
                </>
              ) : (
                grid(found, true, favorites.length > 0 && <FavoritesTile pictures={favorites} onOpen={() => openFolder(true)} />)
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * Three columns of one width; a tile is as tall as its picture, so they fill up unevenly like a bento wall. Each item keeps its column:
 * CSS `columns` would deal all of them out again whenever a picture loads or more are added.
 */
function Columns({ lead, children }: { lead?: ReactNode; children: ReactNode[] }) {
  return (
    <div className="flex items-start gap-2 px-3 pt-1.5 pb-2">
      {[0, 1, 2].map((column) => (
        <div key={column} className="flex min-w-0 flex-1 flex-col gap-2">
          {column === 0 && lead}
          {children.filter((_, i) => i % 3 === column)}
        </div>
      ))}
    </div>
  );
}

type PickerGif = { link: string; url: string; width: number; height: number };
type GifPage = { gifs: PickerGif[]; next: string | null };

/** Giphy and Tenor GIFs together: trending, or the results for the typed query once typing pauses; a click picks the GIF's link. */
function GifGrid({ query, onPick }: { query: string; onPick(link: string): void }) {
  const [term, setTerm] = useState(query.trim());
  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(query.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [query]);
  const results = useInfiniteQuery({
    queryKey: ["gifs", term],
    queryFn: ({ pageParam }) => call<GifPage>("gif_search", { query: term, pos: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next ?? undefined,
    staleTime: 5 * 60_000,
    retry: false,
  });
  // Giphy repeats GIFs across pages (trending especially), and a repeated key breaks the list.
  const gifs = [...new Map((results.data?.pages ?? []).flatMap((page) => page.gifs).map((gif) => [gif.link, gif])).values()];
  if (results.isPending) return <p className="px-3 py-6 text-center text-xs text-fog">{t("Loading…")}</p>;
  if (gifs.length === 0) return <p className="px-3 py-6 text-center text-xs text-fog">{t("No GIFs found.")}</p>;
  return (
    <>
      <Columns>
        {gifs.map((gif) => (
          <button
            key={gif.link}
            type="button"
            onClick={() => onPick(gif.link)}
            style={{ aspectRatio: tileRatio(gif.width, gif.height) }}
            className="block w-full overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.06] transition-shadow hover:ring-signal-line"
          >
            <img src={gif.url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" className="size-full object-cover" />
          </button>
        ))}
      </Columns>
      {results.hasNextPage && <LoadMoreSentinel onVisible={() => void results.fetchNextPage()} busy={results.isFetchingNextPage} />}
    </>
  );
}

/** Calls `onVisible` whenever it comes near the view of the scrolling box it lies in and nothing is loading, so the list keeps filling as the user scrolls. */
function LoadMoreSentinel({ onVisible, busy }: { onVisible(): void; busy: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onVisible);
  callback.current = onVisible;
  useEffect(() => {
    const element = ref.current;
    if (!element || busy) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && callback.current(), {
      root: element.parentElement,
      rootMargin: "400px",
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [busy]);
  return <div ref={ref} aria-hidden className="h-16" />;
}

/** The Favourites folder, as on Discord: the newest favourite as the cover under a tinted veil with the name in the middle; a click opens it. */
function FavoritesTile({ pictures, onOpen }: { pictures: SavedPicture[]; onOpen(): void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      title={t("Favourites")}
      className="group/folder relative block aspect-square w-full overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.06] transition-shadow hover:ring-signal-line"
    >
      <span className="block size-full [&>*]:size-full">{pictures[0] && <Thumb url={pictures[0].url} />}</span>
      <span className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-signal/55 text-paper backdrop-blur-[1px] transition-colors group-hover/folder:bg-signal/45">
        <span className="text-[0.8125rem] font-bold [text-shadow:0_1px_3px_rgb(0_0_0/0.45)]">{t("Favourites")}</span>
        <span className="text-2xs font-semibold text-paper/80 tabular">{pictures.length}</span>
      </span>
    </button>
  );
}

function Thumb({ url }: { url: string }) {
  const source = imageSourceFor(url);
  const resolved = useMediaSource(source ?? "");
  if (!source || !resolved) return <span className="bg-raised" aria-hidden />;
  if (resolved.kind === "video") {
    return <video src={resolved.url} muted playsInline preload="metadata" className="size-full object-cover" />;
  }
  return <GridImage url={resolved.url} />;
}

/** A picture in the grid: the small version of a GIF where its site has one, else the picture itself. */
function GridImage({ url, onRatio, onFailed }: { url: string; onRatio?(width: number, height: number): void; onFailed?(): void }) {
  const [full, setFull] = useState(false);
  const src = full ? url : gridPreview(url);
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={(e) => onRatio?.(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)}
      onError={() => (src === url ? onFailed?.() : setFull(true))}
      className="block size-full object-cover"
    />
  );
}

/** Offers to move the pictures saved on ctrlv.cz to kappalol.com, then shows how far it is; gone once none is left there. */
function CtrlvMoveBar() {
  const left = useSidePicker((s) => onCtrlv(s.pictures).length);
  const { running, done, total, failed } = useCtrlvMove();
  if (running) {
    return (
      <div className="mx-2.5 mb-2 flex flex-col gap-1.5 rounded-lg bg-raised px-3 py-2.5 ring-1 ring-white/[0.04]">
        <div className="flex items-baseline justify-between gap-2 text-2xs">
          <span className="font-semibold text-paper">{t("Moving to kappalol.com")}</span>
          <span className="text-fog tabular">
            {done} / {total}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label={t("Moving to kappalol.com")}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-1.5 overflow-hidden rounded-full bg-white/10"
        >
          <div
            className="h-full origin-left rounded-full bg-signal transition-transform duration-500 ease-out-quick"
            style={{ transform: `scaleX(${done / total})` }}
          />
        </div>
        <MoveHint />
      </div>
    );
  }
  if (left === 0) return null;
  return (
    <div className="mx-2.5 mb-2 flex items-center gap-2.5 rounded-lg bg-raised px-3 py-2 ring-1 ring-white/[0.04]">
      <p role="status" className="min-w-0 flex-1 text-2xs leading-snug text-fog">
        {failed
          ? tn(
              left,
              "{count} picture could not be moved and stays on ctrlv.cz.",
              "{count} pictures could not be moved and stay on ctrlv.cz.",
            )
          : tn(
              left,
              "{count} picture is on ctrlv.cz, which often fails to load.",
              "{count} pictures are on ctrlv.cz, which often fails to load.",
            )}
      </p>
      <button
        type="button"
        onClick={() => void moveCtrlvPictures()}
        className={cn("h-8 shrink-0 rounded-lg px-2.5 text-xs font-bold", KEY_BASE, KEY_PRIMARY)}
      >
        {failed ? t("Try again") : t("Move to kappalol.com")}
      </button>
    </div>
  );
}

function MoveHint() {
  const resumeAt = useCtrlvMove((s) => s.resumeAt);
  const now = useNow();
  return (
    <p className="text-2xs leading-snug text-fog tabular">
      {resumeAt === null
        ? t("You can close SidePicker, it goes on.")
        : t("Short break, goes on in {seconds} s. You can close SidePicker.", { seconds: Math.max(1, Math.ceil((resumeAt - now) / 1000)) })}
    </p>
  );
}

/** What the typed link shows, before it is added. */
function AddPreview({ link }: { link: string }) {
  const source = imageSourceFor(link);
  const media = useMediaSource(source ?? "");
  const [failed, setFailed] = useState(false);
  if (!source || media === null || failed) return <p className="text-2xs text-fog">{t("This link has no image to show.")}</p>;
  if (media === undefined) return <span className="block h-24 w-40 animate-pulse self-center rounded-lg bg-raised" aria-hidden />;
  if (media.kind === "video") {
    return (
      <video
        src={media.url}
        muted
        loop
        autoPlay
        playsInline
        onError={() => setFailed(true)}
        className="max-h-32 max-w-full self-center rounded-lg bg-black object-contain ring-1 ring-white/[0.06]"
      />
    );
  }
  return (
    <img
      src={media.url}
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="max-h-32 max-w-full self-center rounded-lg object-contain ring-1 ring-white/[0.06]"
    />
  );
}

/** Saves a picture by its link without sending it to chat. A Discord attachment image is uploaded first, like when sending. */
function AddRow({ onDone }: { onDone(): void }) {
  const [link, setLink] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [clipboard, setClipboard] = useState<"idle" | "uploading" | "failed">("idle");
  const trimmed = link.trim();
  const kind = trimmed ? savableKind(trimmed) : null;

  const uploadFromClipboard = async (image: Blob) => {
    setClipboard("uploading");
    try {
      setLink(await uploadClipboardImage(image));
      setClipboard("idle");
    } catch {
      setClipboard("failed");
    }
  };

  // A picture already in the clipboard is uploaded as soon as the dialog opens. Reading the clipboard can be refused or empty: then nothing happens.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const items = await navigator.clipboard.read().catch(() => []);
      for (const item of items) {
        const type = item.types.find((candidate) => candidate.startsWith("image/"));
        if (!type) continue;
        const image = await item.getType(type);
        if (!cancelled) await uploadFromClipboard(image);
        return;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const add = async () => {
    if (!kind || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      addPicture(kind === "discord-image" ? await reuploadDiscordImage(trimmed) : trimmed, name.trim() || defaultName(trimmed));
      onDone();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  const field =
    "min-w-0 rounded-md bg-raised px-2.5 py-1.5 text-xs text-paper outline-none ring-1 ring-white/[0.06] placeholder:text-fog focus:ring-signal-line";

  return (
    <div className="flex flex-col gap-1.5 border-t border-seam px-2.5 py-2">
      <input
        autoFocus
        value={link}
        spellCheck={false}
        onChange={(e) => setLink(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && void add()}
        onPaste={(e) => {
          const media = pastedMedia(e.clipboardData);
          if (!media) {
            if (!e.clipboardData.getData("text/plain")) void nativeClipboardImage().then((image) => image && uploadFromClipboard(image));
            return;
          }
          e.preventDefault();
          void uploadFromClipboard(media);
        }}
        placeholder={t("Link to an image or GIF")}
        aria-label={t("Link to an image or GIF")}
        className={field}
      />
      {clipboard === "uploading" && <p className="text-2xs text-fog">{t("Uploading the image from the clipboard…")}</p>}
      {clipboard === "failed" && (
        <p className="text-2xs text-alert" role="alert">
          {t("The image from the clipboard could not be uploaded.")}
        </p>
      )}
      {kind && <AddPreview key={trimmed} link={trimmed} />}
      <div className="flex gap-1.5">
        <input
          value={name}
          maxLength={60}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void add()}
          placeholder={trimmed && kind ? defaultName(trimmed) : t("Name (optional)")}
          aria-label={t("Name")}
          className={cn(field, "flex-1")}
        />
        <button
          type="button"
          disabled={!kind || busy}
          onClick={() => void add()}
          className={cn("h-8 shrink-0 rounded-md px-3 text-xs font-semibold", KEY_BASE, kind && !busy ? KEY_PRIMARY : KEY_NEUTRAL)}
        >
          {t("Add")}
        </button>
      </div>
      {trimmed && !kind && (
        <p className="text-2xs text-fog">
          {t("This link can't be saved: only images and GIFs from known sites work, and Discord GIFs expire.")}
        </p>
      )}
      {failed && (
        <p className="text-2xs text-alert" role="alert">
          {t("Could not save to SidePicker.")}
        </p>
      )}
    </div>
  );
}

/** Tile shapes of the pictures seen so far, so a tile has its shape from the second time it shows. */
const ratios = new Map<string, number>();

const Tile = memo(function Tile({ picture, onPick }: { picture: SavedPicture; onPick(url: string): void }) {
  const source = imageSourceFor(picture.url);
  const media = useMediaSource(source ?? "");
  const [ratio, setRatio] = useState(() => ratios.get(picture.url));
  // By link: a move to another host gives the tile a new one.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const onFailed = () => setFailedUrl(picture.url);
  const [renaming, setRenaming] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const broken = source === null || media === null || failedUrl === picture.url;
  const rootRef = useRef<HTMLDivElement>(null);
  // Every <video> holds a decoder and is slow to open: only those that stay on screen for a moment get one, not those scrolled past.
  const inView = useInView(rootRef, false);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!inView) return;
    const timer = window.setTimeout(() => setSettled(true), 200);
    return () => {
      window.clearTimeout(timer);
      setSettled(false);
    };
  }, [inView]);
  const onRatio = (width: number, height: number) => {
    if (width === 0 || height === 0) return;
    ratios.set(picture.url, tileRatio(width, height));
    setRatio(tileRatio(width, height));
  };
  const action = "flex size-6 items-center justify-center rounded-md bg-black/65 text-paper transition-colors hover:bg-black/85";

  return (
    <div
      ref={rootRef}
      className={cn(
        "group/tile relative overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.06] transition-shadow hover:ring-signal-line",
        // Room for the question even on a wide, short picture.
        confirming && "min-h-[4.75rem]",
      )}
      style={{ aspectRatio: ratio ?? 1 }}
    >
      <button
        type="button"
        disabled={broken}
        onClick={() => onPick(picture.url)}
        title={picture.name}
        className={cn("flex size-full items-center justify-center", broken && "cursor-default")}
      >
        {broken ? (
          <ImageOff className="size-6 text-fog" aria-label={t("This picture no longer loads.")} />
        ) : media === undefined ? (
          <span className="size-full animate-pulse" aria-hidden />
        ) : media.kind === "video" ? (
          <span className="block size-full bg-black">
            {settled && (
              <video
                src={media.url}
                muted
                playsInline
                preload="metadata"
                onLoadedMetadata={(e) => onRatio(e.currentTarget.videoWidth, e.currentTarget.videoHeight)}
                onError={onFailed}
                className="block size-full object-cover"
              />
            )}
          </span>
        ) : (
          <GridImage url={media.url} onRatio={onRatio} onFailed={onFailed} />
        )}
      </button>
      <div className="absolute top-1 right-1 flex gap-1 opacity-0 transition-opacity group-focus-within/tile:opacity-100 group-hover/tile:opacity-100">
        {!broken && media && (
          <button type="button" onClick={() => setViewing(true)} className={action} aria-label={t("View")}>
            <Maximize2 className="size-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => toggleFavorite(picture.id)}
          className={action}
          aria-label={picture.favorite ? t("Remove from favourites") : t("Add to favourites")}
        >
          <Star className={cn("size-3.5", picture.favorite && "fill-current text-signal")} />
        </button>
        <button type="button" onClick={() => setRenaming(true)} className={action} aria-label={t("Rename")}>
          <Pencil className="size-3.5" />
        </button>
        <button type="button" onClick={() => setConfirming(true)} className={action} aria-label={t("Remove")}>
          <Trash2 className="size-3.5" />
        </button>
      </div>
      {renaming ? (
        <input
          autoFocus
          defaultValue={picture.name}
          maxLength={60}
          aria-label={t("Name")}
          onBlur={() => setRenaming(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              renamePicture(picture.id, e.currentTarget.value);
              setRenaming(false);
            } else if (e.key === "Escape") {
              e.stopPropagation();
              setRenaming(false);
            }
          }}
          className="absolute inset-x-1 bottom-1 rounded-sm bg-raised px-1.5 py-0.5 text-2xs text-paper outline-none ring-1 ring-signal-line"
        />
      ) : (
        picture.name && (
          <p className="pointer-events-none absolute inset-x-0 bottom-0 truncate rounded-b-lg bg-gradient-to-t from-black/70 to-transparent px-1.5 pt-4 pb-1 text-2xs text-paper">
            {picture.name}
          </p>
        )
      )}
      {!broken && media?.kind === "video" && !renaming && (
        <button
          type="button"
          onClick={() => setViewing(true)}
          title={t("Play video")}
          aria-label={t("Play video")}
          className={cn(action, "absolute right-1 bottom-1 rounded-full")}
        >
          <Play className="size-3 fill-current" aria-hidden />
        </button>
      )}
      {confirming && (
        <div
          role="alertdialog"
          aria-label={t("Delete this picture?")}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setConfirming(false);
            }
          }}
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-black/85 p-2 text-center"
        >
          <p className="text-xs font-semibold text-paper">{t("Delete this picture?")}</p>
          <div className="flex gap-1.5">
            <button
              autoFocus
              type="button"
              onClick={() => removePicture(picture.id)}
              className="rounded-md bg-alert/90 px-2.5 py-1 text-2xs font-semibold text-paper transition-colors hover:bg-alert"
            >
              {t("Delete")}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="rounded-md bg-raised px-2.5 py-1 text-2xs font-semibold text-paper transition-colors hover:bg-hover"
            >
              {t("Cancel")}
            </button>
          </div>
        </div>
      )}
      {viewing && media && <ImageLightbox url={media.url} kind={media.kind} onClose={() => setViewing(false)} />}
    </div>
  );
});

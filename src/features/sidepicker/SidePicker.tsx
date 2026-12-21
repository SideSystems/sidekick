import { useDeferredValue, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useInfiniteQuery } from "@tanstack/react-query";
import { call } from "@/lib/ipc";
import { ChevronLeft, ImageOff, Maximize2, Pencil, Play, Plus, Search, Star, Trash2 } from "lucide-react";
import { usePanelPosition } from "@/features/emotes/EmotePicker";
import { ImageLightbox, imageSourceFor, useMediaSource } from "@/features/chat/ChatLinks";
import { KEY_BASE, KEY_NEUTRAL, KEY_ON, KEY_PRIMARY } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { addPicture, removePicture, renamePicture, searchPictures, toggleFavorite, useSidePicker, type SavedPicture } from "./store";
import { defaultName, savableKind } from "./savable";
import { reuploadDiscordImage, uploadClipboardImage } from "./upload";
import { countPicture } from "@/features/wrapped/activity";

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

  const found = searchPictures(pictures, deferredQuery);
  const searching = deferredQuery.trim() !== "";
  const favorites = searching ? [] : found.filter((p) => p.favorite);
  // Like Discord: the favourites also have a folder, the first tile of the list. Every picture stays in the list itself.
  const folderOpen = inFolder && favorites.length > 0;

  const pick = (url: string) => {
    countPicture(url);
    onPick(url);
    onClose();
  };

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

  // Three columns of one width; a tile is as tall as its picture, so the columns fill up unevenly like a bento wall.
  const grid = (list: SavedPicture[], withAdd = false, lead?: ReactNode) => (
    <div className="columns-3 gap-2 px-3 pt-1.5 pb-2">
      {lead}
      {list.map((picture) => (
        <Tile key={picture.id} picture={picture} onPick={pick} />
      ))}
      {withAdd && <div className="mb-2 aspect-square break-inside-avoid">{addTile}</div>}
    </div>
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
                  onChange={(e) => setQuery(e.target.value)}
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
                onClick={() => setOnline((on) => !on)}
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
                    onClick={() => setInFolder(false)}
                    className="mx-3 mt-1 flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-mist transition-colors hover:bg-hover hover:text-paper"
                  >
                    <ChevronLeft className="size-4" />
                    {t("Favourites")}
                  </button>
                  {grid(favorites)}
                </>
              ) : (
                grid(found, true, favorites.length > 0 && <FavoritesTile pictures={favorites} onOpen={() => setInFolder(true)} />)
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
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
      <div className="columns-3 gap-2 px-3 pt-1.5 pb-2">
        {gifs.map((gif) => (
          <button
            key={gif.link}
            type="button"
            onClick={() => onPick(gif.link)}
            style={gif.width && gif.height ? { aspectRatio: `${gif.width} / ${gif.height}` } : undefined}
            className="mb-2 block w-full break-inside-avoid overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.06] transition-shadow hover:ring-signal-line"
          >
            <img src={gif.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />
          </button>
        ))}
      </div>
      {results.hasNextPage && <LoadMoreSentinel onVisible={() => void results.fetchNextPage()} busy={results.isFetchingNextPage} />}
    </>
  );
}

/** Calls `onVisible` whenever it scrolls into view and nothing is loading, so the list keeps filling as the user scrolls. */
function LoadMoreSentinel({ onVisible, busy }: { onVisible(): void; busy: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const callback = useRef(onVisible);
  callback.current = onVisible;
  useEffect(() => {
    const element = ref.current;
    if (!element || busy) return;
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && callback.current());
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
      className="group/folder relative mb-2 block aspect-square w-full break-inside-avoid overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.06] transition-shadow hover:ring-signal-line"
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
  return <img src={resolved.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="size-full object-cover" />;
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

/** Saves a picture by its link without sending it to chat. A Discord attachment image is copied to ctrlv first, like when sending. */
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

  // A picture already in the clipboard goes to ctrlv as soon as the dialog opens. Reading the clipboard can be refused or empty: then nothing happens.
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
          const media = [...e.clipboardData.files].find((file) => file.type.startsWith("image/") || file.type.startsWith("video/"));
          if (!media) return;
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

/** Width over height of the pictures seen so far, so a tile has its shape from the second time it shows. */
const ratios = new Map<string, number>();

function Tile({ picture, onPick }: { picture: SavedPicture; onPick(url: string): void }) {
  const source = imageSourceFor(picture.url);
  const media = useMediaSource(source ?? "");
  const [ratio, setRatio] = useState(() => ratios.get(picture.url));
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const broken = source === null || media === null || failed;
  const action = "flex size-6 items-center justify-center rounded-md bg-black/65 text-paper transition-colors hover:bg-black/85";

  return (
    <div
      className={cn(
        "group/tile relative mb-2 break-inside-avoid overflow-hidden rounded-lg bg-raised ring-1 ring-white/[0.06] transition-shadow hover:ring-signal-line",
        // Room for the question even on a very wide, short picture.
        confirming && "min-h-[4.75rem]",
      )}
      // Until the picture is in, hold the shape it had last time; then its own height rules, like Giphy.
      style={loaded ? undefined : { aspectRatio: ratio ?? 1 }}
    >
      <button
        type="button"
        disabled={broken}
        onClick={() => onPick(picture.url)}
        title={picture.name}
        className={cn("flex w-full items-center justify-center", broken ? "h-24 cursor-default" : loaded ? "" : "size-full")}
      >
        {broken ? (
          <ImageOff className="size-6 text-fog" aria-label={t("This picture no longer loads.")} />
        ) : media === undefined ? (
          <span className="size-full animate-pulse" aria-hidden />
        ) : media.kind === "video" ? (
          <span className="relative block w-full bg-black">
            <video
              src={media.url}
              muted
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                const { videoWidth, videoHeight } = e.currentTarget;
                if (videoWidth > 0 && videoHeight > 0) {
                  ratios.set(picture.url, videoWidth / videoHeight);
                  setRatio(videoWidth / videoHeight);
                }
                setLoaded(true);
              }}
              onError={() => setFailed(true)}
              className={cn("block w-full object-cover", loaded ? "h-auto max-h-80" : "size-full")}
            />
            <span className="pointer-events-none absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full bg-black/70 text-paper">
              <Play className="size-2.5 fill-current" aria-hidden />
            </span>
          </span>
        ) : (
          <img
            src={media.url}
            alt=""
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={(e) => {
              const { naturalWidth, naturalHeight } = e.currentTarget;
              if (naturalWidth === 0 || naturalHeight === 0) return;
              ratios.set(picture.url, naturalWidth / naturalHeight);
              setRatio(naturalWidth / naturalHeight);
              setLoaded(true);
            }}
            onError={() => setFailed(true)}
            className={cn("block w-full object-cover", loaded ? "h-auto max-h-80" : "size-full")}
          />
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
}

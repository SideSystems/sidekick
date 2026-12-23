import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from "@dnd-kit/core";
import { rectSortingStrategy, SortableContext, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowLeft,
  Bookmark,
  BookmarkX,
  Check,
  Download,
  Ellipsis,
  Link,
  Music,
  FolderInput,
  FolderMinus,
  FolderPlus,
  Pencil,
  Play,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { clipLink } from "@/features/channel/ClipModal";
import { startClipDownload, type ClipFormat } from "@/features/clips/ClipDownloadToast";
import { getClip } from "@/kick/unofficial/channelMedia";
import { isTwitchClipId } from "@/platforms/twitch/media";
import { cn } from "@/lib/cn";
import { formatDuration } from "@/lib/format";
import { t } from "@/i18n";
import {
  addToFolder,
  createFolder,
  deleteFolder,
  moveSaved,
  renameFolder,
  toggleInFolder,
  unsaveReel,
  useReelsState,
  type SavedReel,
} from "./reelsStore";
import { reelChannelSlug, type Reel } from "./reelsFeed";

const FOLDER_DROP = "folder:";

/** A clip held over a folder goes into it; elsewhere it takes the place of the clip nearest to it. */
const collisions: CollisionDetection = (args) => {
  const folders = pointerWithin(args).filter((c) => String(c.id).startsWith(FOLDER_DROP));
  return folders.length > 0
    ? folders
    : closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => !String(c.id).startsWith(FOLDER_DROP)) });
};

/** The folder shown last in Saved (null: everything saved), kept while the app runs. */
let lastFolder: string | null = null;

/**
 * Saved clips as a grid, with the viewer's folders above it. A clip opens the folder's clips as reels, from that one on; `feed`
 * renders them (the reels page's own feed), and the way back is above it.
 */
export function SavedView({ feed }: { feed(folder: string | null, startAt: string): ReactNode }) {
  const saved = useReelsState((s) => s.saved);
  const folders = useReelsState((s) => s.folders);
  const loaded = useReelsState((s) => s.loaded);
  const [folder, setFolder] = useState(lastFolder);
  const [playing, setPlaying] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ id: string; anchor: DOMRect } | null>(null);
  // A folder deleted meanwhile (here or in another window) falls back to everything.
  const shownFolder = folder && folders.some((f) => f.id === folder) ? folder : null;
  const shown = shownFolder ? saved.filter((r) => r.folders?.includes(shownFolder)) : saved;
  const pick = (id: string | null) => setFolder((lastFolder = id));
  // Clips are dragged to another place in the grid, or onto a folder; a click (moving less) still opens one.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [dragged, setDragged] = useState<SavedReel | null>(null);
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    if (!over) return;
    const target = String(over.id);
    if (target.startsWith(FOLDER_DROP)) addToFolder(String(active.id), target.slice(FOLDER_DROP.length));
    else moveSaved(String(active.id), target);
  };
  // In a folder, taking a clip out means out of that folder; in everything saved, out of Saved.
  const remove = (id: string) => (shownFolder ? toggleInFolder(id, shownFolder) : unsaveReel(id));

  if (playing) {
    return (
      <>
        {feed(shownFolder, playing)}
        <button
          type="button"
          onClick={() => setPlaying(null)}
          className="absolute top-36 left-6 z-10 flex h-8 items-center gap-1.5 rounded-lg bg-white/[0.08] px-3 text-xs font-semibold text-paper ring-1 ring-white/[0.08] backdrop-blur-md transition-colors hover:bg-white/[0.14]"
        >
          <ArrowLeft className="size-3.5" />
          {t("Back to saved")}
        </button>
      </>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      onDragStart={({ active }) => setDragged(saved.find((r) => r.clip.id === active.id) ?? null)}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragged(null)}
    >
      <div className="absolute inset-0 overflow-y-auto px-6 pt-36 pb-8 [scrollbar-width:thin]">
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <FolderChip label={t("All saved")} count={saved.length} active={shownFolder === null} onClick={() => pick(null)} />
          {folders.map((f) => (
            <FolderChip
              key={f.id}
              label={f.name}
              count={saved.filter((r) => r.folders?.includes(f.id)).length}
              active={shownFolder === f.id}
              onClick={() => pick(f.id)}
              onRename={(name) => renameFolder(f.id, name)}
              onDelete={() => deleteFolder(f.id)}
              dropId={f.id}
            />
          ))}
          <NewFolder onCreate={(name) => pick(createFolder(name))} />
        </div>

        {shown.length > 0 ? (
          <SortableContext items={shown.map((r) => r.clip.id)} strategy={rectSortingStrategy}>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-x-4 gap-y-6">
              {shown.map((reel) => (
                <SavedTile
                  key={reel.clip.id}
                  reel={reel}
                  inFolder={shownFolder !== null}
                  onOpen={() => setPlaying(reel.clip.id)}
                  onFolders={(anchor) => setPicker({ id: reel.clip.id, anchor })}
                  onRemove={() => remove(reel.clip.id)}
                  onUnsave={() => unsaveReel(reel.clip.id)}
                />
              ))}
            </div>
          </SortableContext>
        ) : (
          loaded && (
            <p className="pt-24 text-center text-[0.8125rem] text-fog">
              {shownFolder ? t("No clips in this folder yet.") : t("Save clips with the bookmark and they wait for you here.")}
            </p>
          )
        )}
        {picker && <FolderPicker clipId={picker.id} anchor={picker.anchor} onClose={() => setPicker(null)} />}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged?.clip.thumbnailUrl && (
          <img
            src={dragged.clip.thumbnailUrl}
            alt=""
            draggable={false}
            className="aspect-video w-44 cursor-grabbing rounded-lg object-cover opacity-90 shadow-[var(--shadow-pop)] ring-2 ring-signal"
          />
        )}
      </DragOverlay>
    </DndContext>
  );
}

function FolderChip({
  label,
  count,
  active,
  onClick,
  onRename,
  onDelete,
  dropId,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick(): void;
  onRename?(name: string): void;
  onDelete?(): void;
  /** A folder's id: a clip dropped on the chip goes into it. */
  dropId?: string;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: FOLDER_DROP + (dropId ?? ""), disabled: !dropId });
  const [menu, setMenu] = useState<{ x: number; y: number; from?: HTMLElement } | null>(null);
  const [renaming, setRenaming] = useState(false);
  const closeMenu = useCallback(() => setMenu(null), []);
  if (renaming && onRename) {
    return (
      <NameField
        initial={label}
        onDone={(name) => {
          onRename(name);
          setRenaming(false);
        }}
        onCancel={() => setRenaming(false)}
      />
    );
  }
  return (
    <span
      ref={setNodeRef}
      // A folder's own menu: right click, or the dots beside its name. A double click renames it in place.
      onContextMenu={(e) => {
        if (!onDelete) return;
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      onDoubleClick={() => onRename && setRenaming(true)}
      className={cn(
        "group/chip flex h-8 items-center rounded-lg text-xs font-semibold ring-1 transition-[color,background-color,box-shadow,scale] duration-150",
        active ? "bg-white/[0.1] text-paper ring-white/[0.12]" : "text-fog ring-white/[0.07] hover:bg-white/[0.05] hover:text-mist",
        isOver && "scale-105 bg-signal/15 text-paper ring-2 ring-signal",
      )}
    >
      <button type="button" onClick={onClick} aria-pressed={active} className="flex h-full items-center gap-1.5 pr-2.5 pl-3">
        {label}
        <span className="font-medium text-fog tabular">{count}</span>
      </button>
      {onDelete && (
        <button
          type="button"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setMenu({ x: box.left - 6, y: box.bottom + 12, from: e.currentTarget });
          }}
          aria-label={t("Folder {name}", { name: label })}
          aria-haspopup="menu"
          className={cn(
            "-ml-1 mr-1 flex size-5 items-center justify-center rounded-[5px] text-fog transition-opacity group-hover/chip:opacity-100 hover:bg-white/10 hover:text-paper focus-visible:opacity-100",
            menu ? "opacity-100" : "opacity-0",
          )}
        >
          <Ellipsis className="size-3.5" />
        </button>
      )}
      {menu && onDelete && (
        <Menu
          at={menu}
          from={menu.from}
          title={label}
          onClose={closeMenu}
          items={[
            ...(onRename ? [{ label: t("Rename"), icon: Pencil, onSelect: () => setRenaming(true) }] : []),
            { label: t("Delete folder"), hint: t("Its clips stay saved"), icon: Trash2, onSelect: onDelete, danger: true },
          ]}
        />
      )}
    </span>
  );
}

/** A folder's name being typed: Enter or clicking away keeps it, Esc gives up, and so does an empty name. */
function NameField({
  initial = "",
  onDone,
  onCancel,
  className,
}: {
  initial?: string;
  onDone(name: string): void;
  onCancel(): void;
  className?: string;
}) {
  const [name, setName] = useState(initial);
  // Enter unmounts the field and fires blur too: only the first ending counts.
  const ended = useRef(false);
  const end = (keep: boolean) => {
    if (ended.current) return;
    ended.current = true;
    if (keep && name.trim()) onDone(name);
    else onCancel();
  };
  return (
    <input
      autoFocus
      value={name}
      maxLength={60}
      placeholder={t("Folder name")}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => end(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") end(true);
        else if (e.key === "Escape") end(false);
      }}
      className={cn(
        "h-8 w-44 rounded-lg border border-signal-line bg-ink px-2.5 text-xs text-paper outline-none placeholder:text-fog",
        className,
      )}
    />
  );
}

/** "New folder", which turns into a name field; Enter creates it, Esc or leaving it empty gives up. */
function NewFolder({ onCreate, className }: { onCreate(name: string): void; className?: string }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <NameField
        className={className}
        onDone={(name) => {
          onCreate(name);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-fog transition-colors duration-150 hover:bg-white/[0.05] hover:text-paper",
        className,
      )}
    >
      <FolderPlus className="size-3.5" />
      {t("New folder")}
    </button>
  );
}

interface MenuItem {
  label: string;
  hint?: string;
  icon: LucideIcon;
  onSelect(): void;
  danger?: boolean;
  /** A line above it, starting a new group. */
  group?: boolean;
}

export const MENU_WIDTH = 220;

const GOO_FILTER = "sidekick-goo";
/** How long a gooey popup takes to pull back into its button. */
const RETRACT_MS = 220;

interface GooAnchor {
  rect: DOMRect;
  radius: string;
}
interface GooPlace {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A popup opened from a button (`from`) is one gooey piece with it: it grows out of the button a frame after it shows, and `close`
 * pulls it back in before `onClose`. Without a button it opens and closes plainly. `guard` is for a press outside: one on the button
 * itself only closes the popup, its click must not open it again.
 */
function useGooey(from: HTMLElement | null | undefined, onClose: () => void) {
  const [anchor] = useState<GooAnchor | null>(() =>
    from ? { rect: from.getBoundingClientRect(), radius: getComputedStyle(from).borderRadius } : null,
  );
  const [open, setOpen] = useState(false);
  const still = useRef(window.matchMedia("(prefers-reduced-motion: reduce)").matches).current;
  const leaving = useRef(false);
  const close = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    if (!anchor || still) return onClose();
    setOpen(false);
    setTimeout(onClose, RETRACT_MS);
  }, [anchor, still, onClose]);
  useEffect(() => {
    if (still) return setOpen(true);
    let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => setOpen(true))));
    return () => cancelAnimationFrame(frame);
  }, [still]);
  const guard = useCallback(
    (target: Node) => {
      if (from?.parentElement?.contains(target))
        window.addEventListener("click", (e) => e.stopPropagation(), { capture: true, once: true });
    },
    [from],
  );
  return { anchor, open, still, close, guard };
}

/** Classes for a gooey popup's own content: it shows once the goo has grown out, and goes first when it pulls back. */
const gooContent = (open: boolean) =>
  cn("transition-opacity", open ? "opacity-100 delay-100 duration-150" : "pointer-events-none opacity-0 duration-75");

/**
 * The goo under a popup: the button and the popup as blobs of one colour, blurred together and cut back to sharp edges, so where
 * they meet they flow into each other. The filtered layer covers only the two (a whole-window filter lagged over a playing video),
 * and the popup's blob moves by transform alone: it starts squeezed onto the button.
 */
function Goo({
  anchor,
  from,
  place,
  open,
  still,
}: {
  anchor: GooAnchor;
  from: HTMLElement;
  place: GooPlace;
  open: boolean;
  still: boolean;
}) {
  const a = anchor.rect;
  const pad = 24;
  const area = {
    left: Math.min(a.left, place.x) - pad,
    top: Math.min(a.top, place.y) - pad,
    right: Math.max(a.right, place.x + place.width) + pad,
    bottom: Math.max(a.bottom, place.y + place.height) + pad,
  };
  const cx = a.left + a.width / 2;
  const cy = a.top + a.height / 2;
  const neck = {
    x: Math.max(place.x, Math.min(cx, place.x + place.width)) - cx,
    y: Math.max(place.y, Math.min(cy, place.y + place.height)) - cy,
  };
  const thick = Math.max(10, Math.min(22, Math.min(a.width, a.height) * 0.5));
  const squeezed = `translate(${a.left - place.x}px, ${a.top - place.y}px) scale(${a.width / place.width}, ${a.height / place.height})`;
  const transition = still
    ? "none"
    : open
      ? "transform 340ms cubic-bezier(0.34, 1.32, 0.64, 1), opacity 340ms"
      : `transform ${RETRACT_MS}ms cubic-bezier(0.5, 0, 0.75, 0), opacity ${RETRACT_MS}ms`;
  return (
    <>
      <svg aria-hidden className="absolute size-0">
        <filter id={GOO_FILTER}>
          <feGaussianBlur in="SourceGraphic" stdDeviation="6" result="blur" />
          <feColorMatrix in="blur" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 24 -10" result="goo" />
          <feComposite in="SourceGraphic" in2="goo" operator="atop" />
        </filter>
      </svg>
      {/* The popup's shadow, apart from the goo so the filter stays cheap. */}
      <div
        aria-hidden
        className="pointer-events-none fixed z-50 rounded-xl shadow-[var(--shadow-pop)]"
        style={{ left: place.x, top: place.y, width: place.width, height: place.height, opacity: open ? 1 : 0, transition }}
      />
      <div
        aria-hidden
        className="pointer-events-none fixed z-50"
        style={{
          left: area.left,
          top: area.top,
          width: area.right - area.left,
          height: area.bottom - area.top,
          filter: `url(#${GOO_FILTER})`,
        }}
      >
        <div
          className="absolute bg-graphite"
          style={{ left: a.left - area.left, top: a.top - area.top, width: a.width, height: a.height, borderRadius: anchor.radius }}
        />
        <div
          className="absolute origin-left bg-graphite"
          style={{
            left: cx - area.left,
            top: cy - area.top - thick / 2,
            width: Math.hypot(neck.x, neck.y),
            height: thick,
            borderRadius: thick,
            transform: `rotate(${Math.atan2(neck.y, neck.x)}rad) scaleX(${open ? 1 : 0})`,
            transition,
          }}
        />
        <div
          className="absolute origin-top-left rounded-xl bg-graphite"
          style={{
            left: place.x - area.left,
            top: place.y - area.top,
            width: place.width,
            height: place.height,
            transform: open ? "none" : squeezed,
            transition,
          }}
        />
      </div>
      {/* The button's own icon, above the goo that now covers the button. */}
      <span
        aria-hidden
        className="pointer-events-none fixed z-50 flex items-center justify-center text-paper"
        style={{ left: a.left, top: a.top, width: a.width, height: a.height }}
        dangerouslySetInnerHTML={{ __html: from.innerHTML }}
      />
    </>
  );
}

/** A small menu at `at` in the app's menu style; it closes like the folder picker. Opened from a button (`from`), it is gooey. */
function Menu({
  at,
  from,
  title,
  items,
  onClose,
}: {
  at: { x: number; y: number };
  from?: HTMLElement | null;
  title: string;
  items: MenuItem[];
  onClose(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<GooPlace | null>(null);
  const { anchor, open, still, close, guard } = useGooey(from, onClose);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target)) return;
      guard(target);
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && close();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [close, guard]);
  // Kept inside the window.
  useLayoutEffect(() => {
    const width = ref.current?.offsetWidth ?? MENU_WIDTH;
    const height = ref.current?.offsetHeight ?? 0;
    setPlace({
      x: Math.max(8, Math.min(at.x, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(at.y, window.innerHeight - height - 8)),
      width,
      height,
    });
  }, [at.x, at.y]);

  return createPortal(
    <>
      {anchor && from && place && <Goo anchor={anchor} from={from} place={place} open={open} still={still} />}
      <div
        ref={ref}
        role="menu"
        data-context-menu={anchor ? undefined : ""}
        aria-label={title}
        style={{ left: place?.x ?? at.x, top: place?.y ?? at.y, width: MENU_WIDTH }}
        // React events bubble out of a portal: keep them away from the tile's drag and the chip's double click.
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        className={cn(
          "fixed z-50 rounded-xl p-1",
          anchor
            ? gooContent(open)
            : "border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]",
        )}
      >
        <p className="truncate px-2.5 pt-1.5 pb-1 text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase">{title}</p>
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            onClick={(e) => {
              e.stopPropagation();
              close();
              item.onSelect();
            }}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs text-mist transition-colors hover:bg-hover hover:text-paper",
              item.danger && "hover:text-alert",
              item.group && "relative mt-1.5 before:absolute before:inset-x-1 before:-top-1 before:border-t before:border-seam",
            )}
          >
            <item.icon className="size-3.5 shrink-0" />
            <span className="flex min-w-0 flex-col">
              {item.label}
              {item.hint && <span className="text-2xs text-fog">{item.hint}</span>}
            </span>
          </button>
        ))}
      </div>
    </>,
    document.body,
  );
}

function SavedTile({
  reel,
  inFolder,
  onOpen,
  onFolders,
  onRemove,
  onUnsave,
}: {
  reel: SavedReel;
  inFolder: boolean;
  onOpen(): void;
  onFolders(anchor: DOMRect): void;
  onRemove(): void;
  onUnsave(): void;
}) {
  const { clip } = reel;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: clip.id });
  const [menu, setMenu] = useState<{ x: number; y: number; from?: HTMLElement } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const card = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_400);
    return () => clearTimeout(timer);
  }, [copied]);
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      aria-roledescription={attributes["aria-roledescription"]}
      // Right click anywhere on the clip gives the same menu as its dots.
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn("group/tile flex touch-none flex-col gap-2", isDragging && "opacity-30")}
    >
      <div ref={card} className="relative aspect-video overflow-hidden rounded-xl bg-raised ring-1 ring-white/[0.06]">
        <button type="button" onClick={onOpen} aria-label={clip.title} className="absolute inset-0">
          {clip.thumbnailUrl && (
            <img
              src={clip.thumbnailUrl}
              alt=""
              draggable={false}
              loading="lazy"
              className="size-full object-cover transition-transform duration-300 ease-[var(--ease-out-quick)] group-hover/tile:scale-[1.04]"
            />
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors group-hover/tile:bg-black/30">
            <Play className="size-9 fill-current text-paper opacity-0 drop-shadow-lg transition-opacity group-hover/tile:opacity-100" />
          </span>
          {clip.durationSeconds > 0 && (
            <span className="absolute right-2 bottom-2 rounded-md bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-paper tabular">
              {formatDuration(clip.durationSeconds)}
            </span>
          )}
        </button>
        {copied && (
          <span className="pointer-events-none absolute top-2 left-2 flex items-center gap-1 rounded-md bg-black/75 px-1.5 py-0.5 text-2xs font-semibold text-paper motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]">
            <Check className="size-3 text-signal" strokeWidth={3} />
            {t("Copied")}
          </span>
        )}
      </div>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1 px-0.5">
          <p className="line-clamp-2 text-[0.8125rem] leading-snug font-semibold text-paper">{clip.title}</p>
          <p className="truncate text-xs text-fog">{reel.name ?? reel.channelKey}</p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            setMenu({ x: box.right - MENU_WIDTH, y: box.bottom + 12, from: e.currentTarget });
          }}
          aria-label={t("More")}
          aria-haspopup="menu"
          className={cn(
            "-mt-0.5 -mr-1 flex size-7 shrink-0 items-center justify-center rounded-lg text-fog transition-[opacity,background-color,color] group-hover/tile:opacity-100 hover:bg-white/[0.08] hover:text-paper focus-visible:opacity-100",
            menu ? "bg-white/[0.08] text-paper opacity-100" : "opacity-0",
          )}
        >
          <Ellipsis className="size-4" />
        </button>
      </div>
      {menu && (
        <ClipMenu
          reel={reel}
          at={menu}
          from={menu.from}
          onClose={closeMenu}
          onCopied={() => setCopied(true)}
          onFolders={() => card.current && onFolders(card.current.getBoundingClientRect())}
          onRemoveFromFolder={inFolder ? onRemove : undefined}
          onUnsave={onUnsave}
        />
      )}
    </div>
  );
}

/** A clip's menu, the same in Saved and in the reels: its link, downloads and folders. */
export function ClipMenu({
  reel,
  at,
  from,
  onClose,
  onCopied,
  onFolders,
  onRemoveFromFolder,
  onUnsave,
}: {
  reel: Reel;
  at: { x: number; y: number };
  /** The button it opened from, which it grows out of. */
  from?: HTMLElement;
  onClose(): void;
  onCopied(): void;
  onFolders(): void;
  onRemoveFromFolder?(): void;
  /** Left out while the clip isn't saved. */
  onUnsave?(): void;
}) {
  const { clip } = reel;
  const copyLink = () => void navigator.clipboard.writeText(clipLink(clip, reelChannelSlug(reel))).then(onCopied, () => undefined);
  // A saved clip may predate its stream address being known: it is looked up when asked for.
  const download = async (format: ClipFormat) => {
    const url = clip.sourceUrl || (await getClip(clip.id))?.sourceUrl;
    if (url) startClipDownload({ url, title: clip.title }, format);
  };
  return (
    <Menu
      at={at}
      from={from}
      title={clip.title}
      onClose={onClose}
      items={[
        { label: t("Copy link"), icon: Link, onSelect: copyLink },
        // shortcut: the downloader takes Kick's HLS clips only, as in the clip window.
        ...(isTwitchClipId(clip.id)
          ? []
          : [
              { label: t("Download MP4"), icon: Download, onSelect: () => void download("mp4") },
              { label: t("Download audio"), hint: "M4A", icon: Music, onSelect: () => void download("m4a") },
            ]),
        { group: true, label: t("Add to a folder…"), icon: FolderInput, onSelect: onFolders },
        ...(onRemoveFromFolder ? [{ label: t("Remove from this folder"), icon: FolderMinus, onSelect: onRemoveFromFolder }] : []),
        ...(onUnsave ? [{ label: t("Remove from saved"), icon: BookmarkX, onSelect: onUnsave, danger: true, group: true }] : []),
      ]}
    />
  );
}

const PICKER_WIDTH = 248;

/**
 * Asked right after saving (and from a saved clip's bookmark): which folders to put the clip in. Closing it without a pick leaves
 * the clip in Saved only. It sits beside `anchor`, on the left when there's room.
 */
export function FolderPicker({
  clipId,
  anchor,
  from,
  onClose,
}: {
  clipId: string;
  anchor: DOMRect;
  /** The button it opened from, which it grows out of. */
  from?: HTMLElement | null;
  onClose(): void;
}) {
  const folders = useReelsState((s) => s.folders);
  const inFolders = useReelsState((s) => s.saved.find((r) => r.clip.id === clipId)?.folders ?? null);
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(anchor.top);
  const [height, setHeight] = useState(0);
  const goo = useGooey(from, onClose);
  const close = goo.close;

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target)) return;
      goo.guard(target);
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && close();
    // A scroll (the reels moving on, or the grid) leaves it behind where it was: it closes then too.
    const onScroll = (event: Event) => !ref.current?.contains(event.target as Node) && close();
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("wheel", onScroll, { capture: true, passive: true });
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onScroll, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [close, goo.guard]);
  // Kept inside the window: centred on the anchor, moved up when it would run off the bottom.
  useLayoutEffect(() => {
    const height = ref.current?.offsetHeight ?? 0;
    setHeight(height);
    setTop(Math.max(8, Math.min(anchor.top + anchor.height / 2 - height / 2, window.innerHeight - height - 8)));
  }, [anchor, folders.length]);
  // Taken out of Saved meanwhile: nothing left to file.
  useEffect(() => {
    if (inFolders === null) onClose();
  }, [inFolders, onClose]);
  if (inFolders === null) return null;

  const left =
    anchor.left - PICKER_WIDTH - 12 >= 8
      ? anchor.left - PICKER_WIDTH - 12
      : Math.min(anchor.right + 12, window.innerWidth - PICKER_WIDTH - 8);
  return createPortal(
    <>
      {goo.anchor && from && height > 0 && (
        <Goo anchor={goo.anchor} from={from} place={{ x: left, y: top, width: PICKER_WIDTH, height }} open={goo.open} still={goo.still} />
      )}
      <div
        ref={ref}
        role="dialog"
        aria-label={t("Save to a folder")}
        style={{ left, top, width: PICKER_WIDTH }}
        className={cn(
          "fixed z-50 flex flex-col gap-1 rounded-xl p-1.5",
          goo.anchor
            ? gooContent(goo.open)
            : "border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]",
        )}
      >
        <div className="flex items-center gap-2 px-2 pt-1 pb-1.5">
          <Bookmark className="size-3.5 fill-signal text-signal" />
          <span className="flex-1 text-xs font-semibold text-paper">{t("Saved")}</span>
          <button
            type="button"
            onClick={() => {
              close();
              unsaveReel(clipId);
            }}
            className="rounded-md px-1.5 py-0.5 text-2xs font-medium text-fog transition-colors hover:bg-white/[0.06] hover:text-alert"
          >
            {t("Remove")}
          </button>
        </div>
        <p className="px-2 text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase">{t("Add to a folder")}</p>
        <div className="flex max-h-56 flex-col overflow-y-auto">
          {folders.map((f) => {
            const inside = inFolders.includes(f.id);
            return (
              <button
                key={f.id}
                type="button"
                role="menuitemcheckbox"
                aria-checked={inside}
                onClick={() => toggleInFolder(clipId, f.id)}
                className="flex h-8 items-center gap-2.5 rounded-lg px-2 text-left text-xs text-mist transition-colors hover:bg-hover hover:text-paper"
              >
                <span
                  className={cn(
                    "flex size-4 shrink-0 items-center justify-center rounded-[4px] ring-1 transition-colors",
                    inside ? "bg-signal text-signal-ink ring-signal" : "ring-white/20",
                  )}
                >
                  {inside && <Check className="size-3" strokeWidth={3} />}
                </span>
                <span className="truncate">{f.name}</span>
              </button>
            );
          })}
        </div>
        <NewFolder className="w-full justify-start px-2" onCreate={(name) => toggleInFolder(clipId, createFolder(name))} />
        <button
          type="button"
          onClick={close}
          className="mt-0.5 flex h-8 items-center justify-center gap-1.5 rounded-lg bg-white/[0.06] text-xs font-semibold text-paper transition-colors hover:bg-white/[0.1]"
        >
          {inFolders.length > 0 && <Check className="size-3.5" />}
          {t("Done")}
        </button>
      </div>
    </>,
    document.body,
  );
}

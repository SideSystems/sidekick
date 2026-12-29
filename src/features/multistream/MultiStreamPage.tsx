import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { useChannelIdentity } from "@/features/channel/useChannelIdentity";
import { useLiveNow } from "@/features/channel/useLiveNow";
import { KickMark, PlatformMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import { twitchKeyFromUrl, useTwitchChannel } from "@/platforms/twitch/channel";
import { keyOf, parseChannelKey } from "@/lib/channelKey";
import {
  ChevronDown,
  ChevronUp,
  GripVertical,
  LayoutGrid,
  Maximize2,
  MessageSquare,
  MessageSquareOff,
  PanelRightOpen,
  PictureInPicture2,
  Plus,
  Rows2,
  X,
} from "lucide-react";
import { barButtonClass } from "@/components/Popover";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/Avatar";
import { Popover } from "@/components/Popover";
import { ViewerCount } from "@/components/LiveSignal";
import { useSettings } from "@/features/settings/settings";
import { syncVideoHole } from "@/features/player/videoHole";
import { closeMiniPlayer } from "@/features/player/miniPlayer";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { ChatPanel } from "@/features/chat/ChatPanel";
import { useChannel } from "@/features/channel/useChannel";
import { useFeedBuffer, ChatFeed, MultiChatInput, OverlayChat, streamColor, useTabAlert, useTabAlerts } from "./multiChat";
import { MultiPlayer } from "./MultiPlayer";
import { useTrackWatching } from "./multiWatch";
import { OverlaySettings } from "./OverlaySettings";
import { closePip, openPip, usePip, watchPip } from "./pip";
import {
  addStream,
  displayOrder,
  swapStreams,
  loadMulti,
  MAX_STREAMS,
  removeStream,
  setAudio,
  setChat,
  setFocus,
  DEFAULT_CHAT_WIDTH,
  MAX_CHAT_WIDTH,
  MIN_CHAT_WIDTH,
  DEFAULT_SPLIT,
  overlayOf,
  setChatDock,
  setChatHidden,
  setToolbarHidden,
  setChatWidth,
  setOverlay,
  setOverlayStyle,
  setSplit,
  setLayout,
  setQuality,
  setTarget,
  setVolume,
  streamSound,
  useMulti,
  type ChatDock,
  type MultiState,
  type Split,
} from "./multiStore";
import { computeMultiGrid, GAP_PX, PAD_PX, resizeBetweenEdge, seamAt, shareAt } from "./multiLayout";
import { DROP_ATTR, MultiDropOverlay, tileTransitionName, useChannelDrop, withViewTransition } from "./channelDrag";
import { t } from "@/i18n";
import { useMultistreamActivity } from "@/features/wrapped/useWatchActivity";

/** Watching up to four streams at once: the layout, the sound and the chat are the viewer's to set. */
export function MultiStreamPage() {
  const state = useMulti();
  const { slugs, layout, focus, chat, chatHidden, toolbarHidden } = state;
  useTrackWatching();
  useMultistreamActivity(slugs.length);

  // One stream plays at a time in the app: the mini player would talk over the grid.
  useEffect(() => {
    closeMiniPlayer();
    void loadMulti();
  }, []);
  useEffect(watchPip, []);

  const order = displayOrder(slugs, layout, focus);
  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Every stream's chat stays connected whichever tab or mode is showing; the overlay, the tabs and the message box read from these. */}
      {slugs
        .filter((slug) => parseChannelKey(slug).platform === "kick")
        .map((slug) => (
          <ChatFeed key={slug} slug={slug} />
        ))}
      {/* With no streams the toolbar stays: it holds the way to add one. */}
      {(!toolbarHidden || slugs.length === 0) && (
        <div className="relative z-10 shrink-0">
          <Toolbar state={state} />
          {slugs.length > 0 && <StowTab edge="bottom" label={t("Hide toolbar")} onClick={() => setToolbarHidden(true)} />}
        </div>
      )}
      {slugs.length === 0 ? (
        <EmptyState />
      ) : (
        <div className="flex min-h-0 flex-1">
          {chat === "tabs" && chatHidden && state.chatDock === "left" && (
            <div className="shrink-0 pt-2 pl-2">
              <button
                type="button"
                onClick={() => setChatHidden(false)}
                aria-label={t("Show chat")}
                title={t("Show chat")}
                className={barButtonClass(false)}
              >
                <PanelRightOpen className="size-[17px] rotate-180" />
              </button>
            </div>
          )}
          <div className="relative flex min-w-0 flex-1 flex-col">
            {toolbarHidden && <RevealButton edge="top" label={t("Show toolbar")} onClick={() => setToolbarHidden(false)} />}
            <Grid order={order} state={state} />
            {chat === "overlay" &&
              (state.overlayStyle.input ? (
                <div data-chat-drop className="relative shrink-0 border-t border-seam bg-graphite">
                  <StowTab edge="top" label={t("Hide message box")} onClick={() => setOverlayStyle({ input: false })} />
                  <MultiChatInput slugs={slugs} />
                </div>
              ) : (
                <RevealButton edge="bottom" label={t("Write a message")} onClick={() => setOverlayStyle({ input: true })} />
              ))}
          </div>
          {chat === "tabs" && chatHidden && state.chatDock !== "left" && (
            // Where the chat was: the way back to it.
            <div className="shrink-0 pt-2 pr-2">
              <button
                type="button"
                onClick={() => setChatHidden(false)}
                aria-label={t("Show chat")}
                title={t("Show chat")}
                className={barButtonClass(false)}
              >
                <PanelRightOpen className="size-[17px]" />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: React.ReactNode; hint?: string }[];
  onChange(value: T): void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-2xs font-semibold tracking-wide text-fog uppercase">{t(label)}</span>
      <div role="group" aria-label={label} className="flex items-center gap-0.5 rounded-lg bg-graphite p-0.5 ring-1 ring-white/[0.05]">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            aria-pressed={value === o.value}
            title={t(o.hint)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors",
              value === o.value ? "bg-signal text-signal-ink" : "text-mist hover:bg-hover hover:text-paper",
            )}
          >
            {o.icon}
            {t(o.label)}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toolbar({ state }: { state: MultiState }) {
  const full = state.slugs.length >= MAX_STREAMS;
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2">
      <h1 className="text-sm font-semibold text-paper">{t("Multistream")}</h1>
      <Segmented
        label={t("Layout")}
        value={state.layout}
        onChange={setLayout}
        options={[
          { value: "grid", label: "Equal", icon: <LayoutGrid className="size-3.5" />, hint: t("Every stream the same size") },
          {
            value: "focus",
            label: "Focus",
            icon: <Rows2 className="size-3.5 -rotate-90" />,
            hint: t("One stream big, the others in a strip beside it"),
          },
          {
            value: "stack",
            label: t("Stacked"),
            icon: <Rows2 className="size-3.5" />,
            hint: t("Streams stacked vertically one under another"),
          },
        ]}
      />
      <Segmented
        label={t("Sound")}
        value={state.audio}
        onChange={setAudio}
        options={[
          { value: "focus", label: t("Focused stream"), hint: t("Only the focused stream plays") },
          { value: "mix", label: "Mix", hint: t("Every stream plays, each at the volume set in its own player") },
        ]}
      />
      <Segmented
        label={t("Chat")}
        value={state.chat}
        onChange={setChat}
        options={[
          { value: "tabs", label: "Tabs", hint: "A chat beside the video with a tab for each stream" },
          { value: "overlay", label: t("Over the video"), hint: t("Each stream's chat over its own picture, one message box below") },
        ]}
      />
      {state.chat === "overlay" && <OverlaySettings />}
      <span className="flex-1" />
      <span className="text-2xs text-fog tabular">
        {state.slugs.length} / {MAX_STREAMS}
      </span>
      <AddStream disabled={full} />
    </div>
  );
}

/** Distance from the grid's top or bottom middle within which a reveal button shows (px). */
const REVEAL_NEAR_Y = 80;
const REVEAL_NEAR_X = 180;

/**
 * The way back to something put away (the toolbar above, the message box below): floating over the top or bottom middle of the
 * streams, shown only while the pointer is near it. It reads the pointer on the grid instead of covering it, so the players' controls
 * under it keep their clicks.
 */
function RevealButton({ edge, label, onClick }: { edge: "top" | "bottom"; label: string; onClick(): void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const area = ref.current?.parentElement;
    if (!area) return;
    const onMove = (event: PointerEvent) => {
      const rect = area.getBoundingClientRect();
      const fromEdge = edge === "top" ? event.clientY - rect.top : rect.bottom - event.clientY;
      setNear(fromEdge < REVEAL_NEAR_Y && Math.abs(event.clientX - (rect.left + rect.width / 2)) < REVEAL_NEAR_X);
    };
    const onLeave = () => setNear(false);
    area.addEventListener("pointermove", onMove);
    area.addEventListener("pointerleave", onLeave);
    return () => {
      area.removeEventListener("pointermove", onMove);
      area.removeEventListener("pointerleave", onLeave);
    };
  }, [edge]);
  return (
    <button
      ref={ref}
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      // The same pill as the tab that put it away, on the very edge: small enough to stay clear of the tiles' buttons.
      className={cn(
        TAB_CLASS,
        "z-20 transition-[opacity,translate,border-color,color] duration-200 ease-out-quick",
        edge === "top" ? "top-0.5" : "bottom-0.5",
        near
          ? "translate-y-0 opacity-100"
          : cn(
              "pointer-events-none opacity-0 focus-visible:pointer-events-auto focus-visible:translate-y-0 focus-visible:opacity-100",
              edge === "top" ? "-translate-y-2" : "translate-y-2",
            ),
      )}
    >
      {edge === "top" ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
    </button>
  );
}

/** The look shared by the tabs that put the toolbar and the message box away and the ones that bring them back. */
const TAB_CLASS =
  "absolute left-1/2 flex h-4 w-9 -translate-x-1/2 items-center justify-center rounded-full border border-seam bg-graphite text-fog shadow-sm hover:border-signal-line hover:text-paper";

/** A tab on a seam, in the middle: puts away what it sits on (the toolbar, the message box). */
function StowTab({ edge, label, onClick }: { edge: "top" | "bottom"; label: string; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(TAB_CLASS, "z-10 transition-colors", edge === "top" ? "-top-2" : "-bottom-2")}
    >
      {edge === "top" ? <ChevronDown className="size-3" /> : <ChevronUp className="size-3" />}
    </button>
  );
}

function AddStream({ disabled }: { disabled: boolean }) {
  const { snapshot } = useLiveFollows();
  const slugs = useMulti((s) => s.slugs);
  const [name, setName] = useState("");
  const live = [...snapshot.streams.values()].filter((s) => !slugs.includes(keyOf(s))).sort((a, b) => b.viewers - a.viewers);
  return (
    <Popover
      label={t("Add a stream")}
      className="w-[320px]"
      trigger={() => (
        <span
          className={cn(
            "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors",
            disabled ? "bg-raised text-fog" : "bg-signal text-signal-ink hover:bg-signal-hover",
          )}
        >
          <Plus className="size-4" /> {t("Add stream")}
        </span>
      )}
    >
      {(close) => (
        <div className="flex max-h-[420px] flex-col gap-2 p-2">
          {disabled ? (
            <p className="px-2 py-3 text-xs text-fog">
              {t("All")} {MAX_STREAMS} {t("places are taken. Remove a stream to add another.")}
            </p>
          ) : (
            <>
              <form
                className="flex gap-1.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (addStream(twitchKeyFromUrl(name) ?? name)) {
                    setName("");
                    close();
                  }
                }}
              >
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("Channel name")}
                  aria-label={t("Channel name")}
                  maxLength={80}
                  className="h-9 min-w-0 flex-1 rounded-lg border border-seam bg-ink px-3 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
                />
                <button type="submit" className="rounded-lg bg-signal px-3 text-xs font-semibold text-signal-ink hover:bg-signal-hover">
                  {t("Add")}
                </button>
              </form>
              <p className="px-1 text-2xs font-semibold tracking-wide text-fog uppercase">{t("Live now, from your follows")}</p>
              <ul className="flex flex-col gap-0.5 overflow-y-auto">
                {live.length === 0 && <li className="px-2 py-2 text-xs text-fog">{t("Nobody you follow is live.")}</li>}
                {live.map((s) => (
                  <li key={keyOf(s)}>
                    <button
                      type="button"
                      onClick={() => {
                        addStream(keyOf(s));
                        close();
                      }}
                      className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-hover"
                    >
                      <span className="relative shrink-0">
                        <Avatar src={s.avatarUrl} name={s.username} size={30} live />
                        <PlatformMark platform={s.platform} size={12} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[0.8125rem] font-semibold text-paper">{s.username}</span>
                        <span className="block truncate text-2xs text-fog">{s.category?.name ?? s.title}</span>
                      </span>
                      <ViewerCount viewers={s.viewers} />
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </Popover>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
      <LayoutGrid className="size-8 text-fog" />
      <h2 className="text-base font-semibold text-paper">
        {t("Watch up to")} {MAX_STREAMS} {t("streams at once")}
      </h2>
      <p className="max-w-sm text-xs text-fog">
        {t("Pick the streams with Add stream. You choose how big each one is, which one you hear and how the chat is shown.")}
      </p>
    </div>
  );
}

/** Drag payload MIME type when moving the docked chat panel between slots. */
const CHAT_DOCK_TYPE = "application/x-sidekick-chat-dock";

function Grid({ order, state }: { order: string[]; state: MultiState }) {
  const n = order.length;
  // While dragging a seam the grid follows the pointer; the split is saved when the pointer lets go.
  const [draft, setDraft] = useState<Split | null>(null);
  const [draftChatWidth, setDraftChatWidth] = useState<number | null>(null);
  const [draggingChat, setDraggingChat] = useState(false);
  const split = draft ?? state.split;
  const liveChatWidth = draftChatWidth ?? state.chatWidth;
  const showDockedChat = state.chat === "tabs" && !state.chatHidden;
  const gridLayout = computeMultiGrid(state.layout, n, state.chatDock, split, liveChatWidth, showDockedChat);
  const ref = useRef<HTMLDivElement>(null);
  const colKey = state.layout === "focus" ? "focusCol" : "col";
  const { seamInset } = gridLayout;
  const seam = (key: keyof Split, vertical: boolean) => {
    const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      const share = vertical ? shareAt(event.clientX - rect.left, rect.width, seamInset) : shareAt(event.clientY - rect.top, rect.height);
      const [min, max] = key === "focusCol" ? [0.3, 0.9] : [0.15, 0.85];
      setDraft({ ...split, [key]: Math.min(max, Math.max(min, share)) });
    };
    const onPointerUp = () => {
      if (draft) setSplit(draft);
      setDraft(null);
    };
    return (
      <div
        key={key}
        role="separator"
        aria-orientation={vertical ? "vertical" : "horizontal"}
        aria-label={t("Resize streams")}
        title={t("Drag to resize · double-click to reset")}
        onPointerDown={(event) => event.currentTarget.setPointerCapture(event.pointerId)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => setSplit({ [key]: DEFAULT_SPLIT[key] })}
        className={cn(
          "group/seam absolute z-10 flex items-center justify-center",
          vertical ? "inset-y-2 w-2 -translate-x-1/2 cursor-col-resize" : "h-2 -translate-y-1/2 cursor-row-resize",
        )}
        style={
          vertical
            ? { left: seamAt(split[key], seamInset) }
            : { top: seamAt(split[key]), left: PAD_PX + seamInset.left, right: PAD_PX + seamInset.right }
        }
      >
        <span
          className={cn(
            "rounded-full bg-white/15 opacity-0 transition-[opacity,background-color] duration-150 group-hover/seam:bg-signal group-hover/seam:opacity-100",
            vertical ? "h-12 w-1" : "h-1 w-12",
            draft && "bg-signal opacity-100",
          )}
        />
      </div>
    );
  };
  // A tile dragged by its name onto another swaps places with it.
  const [held, setHeld] = useState<string | null>(null);
  const [overTile, setOverTile] = useState<string | null>(null);
  // A channel dragged from the sidebar onto the grid joins it.
  useChannelDrop("multi", (dropped) => void addStream(dropped.key));
  // A tile that only changes places, or shrinks while it is held, keeps its size: nothing else would tell mpv where it went.
  useLayoutEffect(syncVideoHole);
  const moveChatTo = (nextDock: ChatDock) => {
    setDraggingChat(false);
    if (nextDock === state.chatDock) return;
    withViewTransition(() => flushSync(() => setChatDock(nextDock)));
  };
  return (
    <div ref={ref} className="relative grid min-h-0 flex-1 gap-2 p-2" style={gridLayout.style} {...{ [DROP_ATTR]: "multi" }}>
      {/* The tiles keep their place in the page (a moved video element would start over); grid placement puts them where they show. */}
      {state.slugs.map((slug) => {
        const i = order.indexOf(slug);
        return (
          <Tile
            key={slug}
            slug={slug}
            state={state}
            n={n}
            style={{ ...(gridLayout.tiles[i] ?? {}), viewTransitionName: tileTransitionName(slug) }}
            held={held === slug}
            target={overTile === slug && held !== null && held !== slug}
            drag={{
              start: () => setHeld(slug),
              end: () => {
                setHeld(null);
                setOverTile(null);
              },
              enter: () => held !== null && setOverTile(slug),
              drop: () => {
                if (held && held !== slug) swapAnimated(held, slug);
                setHeld(null);
                setOverTile(null);
              },
            }}
          />
        );
      })}
      {showDockedChat && gridLayout.chat && (
        <ChatTabs
          slugs={state.slugs}
          dock={gridLayout.effectiveDock}
          layout={state.layout}
          style={gridLayout.chat}
          chatWidth={liveChatWidth}
          split={split}
          gridRef={ref}
          onDragWidth={setDraftChatWidth}
          onDragBetween={(nextWidth, nextShare) => {
            setDraftChatWidth(nextWidth);
            setDraft({ ...split, [colKey]: nextShare });
          }}
          onCommitBetween={(nextWidth, nextShare) => {
            setChatWidth(nextWidth);
            setSplit({ [colKey]: nextShare });
            setDraftChatWidth(null);
            setDraft(null);
          }}
          onResetBetween={() => {
            setChatWidth(DEFAULT_CHAT_WIDTH);
            setSplit({ [colKey]: DEFAULT_SPLIT[colKey] });
          }}
          onDragChatStart={() => setDraggingChat(true)}
          onDragChatEnd={() => setDraggingChat(false)}
        />
      )}
      <MultiDropOverlay id="multi" current={null} full={n >= MAX_STREAMS} />
      {draggingChat && (
        <ChatDockOverlay
          current={gridLayout.effectiveDock}
          canBetween={n >= 2}
          canTile={state.layout === "grid" && n === 3}
          onSelect={moveChatTo}
        />
      )}
      {gridLayout.showColSeam && seam(colKey, true)}
      {gridLayout.showRowSeam && seam("row", false)}
    </div>
  );
}

/** Drop overlay shown while dragging the multistream chat handle so players never swallow drop events. */
function ChatDockOverlay({
  current,
  canBetween,
  canTile,
  onSelect,
}: {
  current: ChatDock;
  canBetween: boolean;
  canTile: boolean;
  onSelect(dock: ChatDock): void;
}) {
  const [over, setOver] = useState<ChatDock | null>(null);
  const zones: Array<{ dock: ChatDock; label: string; hint: string }> = [
    { dock: "left", label: t("Left"), hint: t("Dock chat on the left side") },
    ...(canBetween ? [{ dock: "between" as const, label: t("Between streams"), hint: t("Place chat right between streams") }] : []),
    ...(canTile ? [{ dock: "tile" as const, label: t("4th grid tile"), hint: t("Fill the open quadrant in the 2×2 grid") }] : []),
    { dock: "right", label: t("Right"), hint: t("Dock chat on the right side") },
  ];
  return (
    <div
      className="absolute inset-2 z-30 flex items-stretch gap-3 rounded-xl bg-ink/75 p-4 backdrop-blur-sm motion-safe:animate-[fade-in_120ms_ease-out]"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(CHAT_DOCK_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
      }}
    >
      {zones.map((zone) => {
        const active = over === zone.dock;
        const isCurrent = current === zone.dock;
        return (
          <div
            key={zone.dock}
            onDragEnter={(e) => {
              if (e.dataTransfer.types.includes(CHAT_DOCK_TYPE)) setOver(zone.dock);
            }}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes(CHAT_DOCK_TYPE)) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== zone.dock) setOver(zone.dock);
            }}
            onDragLeave={() => setOver((prev) => (prev === zone.dock ? null : prev))}
            onDrop={(e) => {
              if (!e.dataTransfer.types.includes(CHAT_DOCK_TYPE)) return;
              e.preventDefault();
              onSelect(zone.dock);
            }}
            className={cn(
              "flex flex-1 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-3 text-center transition-colors duration-150",
              active
                ? "border-signal bg-signal/15 text-paper"
                : isCurrent
                  ? "border-white/25 bg-white/[0.06] text-paper"
                  : "border-white/15 bg-white/[0.025] text-mist",
            )}
          >
            <span className="text-sm font-semibold">{zone.label}</span>
            <span className="text-2xs text-fog">{isCurrent ? t("Current position") : zone.hint}</span>
          </div>
        );
      })}
    </div>
  );
}

type TileDrag = { start(): void; end(): void; enter(): void; drop(): void };

/** The type a dragged tile carries, so only tiles (not files or links) are taken as drops. */
const TILE_TYPE = "application/x-sidekick-tile";

function Tile({
  slug,
  state,
  n,
  style,
  held,
  target,
  drag,
}: {
  slug: string;
  state: MultiState;
  n: number;
  style: CSSProperties;
  /** This tile is being dragged to another place. */
  held: boolean;
  /** A held tile is over this one: dropping swaps them. */
  target: boolean;
  drag: TileDrag;
}) {
  const focused = state.focus === slug;
  const sound = streamSound(state, slug);
  const color = streamColor(state.slugs, slug);
  const popped = usePip((s) => s.slugs.includes(slug));
  const overlay = overlayOf(state, slug);
  const live = useLiveNow(slug);
  const clickToFocus = state.audio === "focus" && !focused && n > 1 && !popped;
  const onTileClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!clickToFocus || document.fullscreenElement) return;
    const el = event.target as Element | null;
    if (el?.closest("button, a, input, select, textarea, [data-player-controls], [data-overlay-box], [role='menu'], [role='dialog']")) {
      return;
    }
    if (state.layout === "focus") withViewTransition(() => flushSync(() => setFocus(slug)));
    else setFocus(slug);
  };
  return (
    <div
      // The focus is marked quietly (a faint edge in its colour and a dot by its name), so it does not pull the eye while watching.
      data-hole-still
      className={cn(
        "group/tile relative min-h-0 overflow-hidden rounded-xl ring-1 ring-white/[0.07] transition-[box-shadow,opacity,scale] duration-200 ease-out-quick",
        clickToFocus && "cursor-pointer",
        held && "scale-[0.98] opacity-50",
        target && "ring-2 ring-signal",
      )}
      style={{
        ...style,
        ...(focused && n > 1 && !target ? { boxShadow: `0 0 0 1px color-mix(in srgb, ${color} 25%, transparent)` } : null),
      }}
      onClick={onTileClick}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(TILE_TYPE)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDragEnter={(event) => event.dataTransfer.types.includes(TILE_TYPE) && drag.enter()}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes(TILE_TYPE)) return;
        event.preventDefault();
        drag.drop();
      }}
    >
      {target && (
        <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-black/45 motion-safe:animate-[fade-in_120ms_ease-out]">
          <span className="rounded-full bg-signal px-3 py-1 text-xs font-semibold text-signal-ink shadow-[var(--shadow-pop)]">
            {t("Swap places")}
          </span>
        </div>
      )}
      {popped ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black text-center">
          <PictureInPicture2 className="size-6 text-fog" />
          <p className="text-xs text-mist">{t("Playing in its own window")}</p>
          <button
            type="button"
            onClick={() => closePip(slug)}
            className="rounded-lg bg-raised px-3 py-1.5 text-xs font-semibold text-paper hover:bg-hover"
          >
            {t("Back to the multistream")}
          </button>
        </div>
      ) : (
        <MultiPlayer
          slug={slug}
          viewers={live?.viewers}
          onPip={() => openPip(slug)}
          quality={state.qualities[slug] ?? "auto"}
          onQuality={(value) => setQuality(slug, value)}
          small={state.layout === "focus" && !focused && n > 1}
          sound={sound}
          onSound={(volume, muted) => {
            // Turning up a stream that is silent because another one is the focus: this one is the focus now.
            if (state.audio === "focus" && !focused && !muted) setFocus(slug);
            setVolume(slug, volume, muted);
          }}
        />
      )}
      {state.chat === "overlay" && <OverlayChat slug={slug} />}
      <div className="pointer-events-none absolute top-2 left-2 z-10 flex items-center gap-1.5">
        <span
          draggable={n > 1}
          onDragStart={(event) => {
            event.dataTransfer.setData(TILE_TYPE, slug);
            event.dataTransfer.effectAllowed = "move";
            drag.start();
          }}
          onDragEnd={drag.end}
          title={n > 1 ? t("Drag to move the stream to another place") : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-md bg-black/65 px-2 py-0.5 text-xs font-semibold",
            n > 1 && "pointer-events-auto cursor-grab transition-colors hover:bg-black/85 active:cursor-grabbing",
          )}
          style={{ color }}
        >
          {n > 1 && <GripVertical aria-hidden className="-ml-1 size-3.5 opacity-60" />}
          {focused && n > 1 && <span aria-label={t("Focused stream")} className="size-1.5 rounded-full" style={{ background: color }} />}
          {parseChannelKey(slug).slug}
          {parseChannelKey(slug).platform === "twitch" ? (
            <SocialIcon platform="twitch" className="size-3.5 text-[#a970ff]" />
          ) : (
            <KickMark className="h-3 w-auto fill-[#53FC18]" />
          )}
          {live && <ViewerCount viewers={live.viewers} className="ml-0.5 font-medium text-paper" />}
        </span>
      </div>
      <div className="absolute top-2 right-2 flex items-center gap-1.5 opacity-0 transition-opacity duration-150 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100">
        {state.chat === "overlay" && (
          <TileButton
            label={overlay.hidden ? t("Show chat") : t("Hide chat")}
            onClick={() => setOverlay(slug, { hidden: !overlay.hidden })}
            icon={overlay.hidden ? <MessageSquare className="size-4" /> : <MessageSquareOff className="size-4" />}
          />
        )}
        {!popped && (
          <TileButton
            label={t("Picture in picture: the stream in a window of its own")}
            onClick={() => openPip(slug)}
            icon={<PictureInPicture2 className="size-4" />}
          />
        )}
        {n > 1 && !focused && (
          <TileButton label={t("Make this the focus")} onClick={() => setFocus(slug)} icon={<Maximize2 className="size-4" />} />
        )}
        <TileButton label={t("Remove from multistream")} onClick={() => removeStream(slug)} icon={<X className="size-4" />} />
      </div>
    </div>
  );
}

/** Swaps two tiles, gliding each to its new place where the browser can (a view transition), at once where it cannot. */
function swapAnimated(a: string, b: string): void {
  withViewTransition(() => flushSync(() => swapStreams(a, b)));
}

function TileButton({ label, icon, onClick }: { label: string; icon: React.ReactNode; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="flex size-8 items-center justify-center rounded-lg bg-black/70 text-paper transition-colors hover:bg-black/90"
    >
      {icon}
    </button>
  );
}

/** One tab: the streamer's picture and name, and the mention count when the tab is not open. */
/** Name, picture and user id of a stream's channel, whichever platform it is on. */
function useStreamIdentity(key: string | null): { name: string; avatarUrl: string | null; userId: number | null } | null {
  const { platform, slug } = parseChannelKey(key ?? "");
  const kick = useChannel(platform === "kick" ? slug : "").identity;
  const twitch = useTwitchChannel(platform === "twitch" ? slug : "").data?.identity;
  const identity = platform === "twitch" ? twitch : kick;
  return identity ? { name: identity.name, avatarUrl: identity.avatarUrl, userId: identity.userId } : null;
}

function ChatTab({ slug, color, selected }: { slug: string; color: string; selected: boolean }) {
  const identity = useStreamIdentity(slug);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={() => setTarget(slug)}
      className={cn(
        "flex shrink-0 items-center gap-1.5 rounded-md py-1 pr-2.5 pl-1.5 text-xs font-semibold transition-colors",
        selected ? "bg-white/[0.07]" : "text-fog hover:bg-white/[0.04] hover:text-paper",
      )}
      style={selected ? { color } : undefined}
    >
      <Avatar src={identity?.avatarUrl ?? null} name={identity?.name ?? slug} size={18} />
      {identity?.name ?? slug}
      <TabBadge slug={slug} />
    </button>
  );
}

/** A tab that is not open shows how many times the viewer was mentioned there since it was last open. Ordinary messages are not counted. */
function TabBadge({ slug }: { slug: string }) {
  const alert = useTabAlert(slug);
  if (!alert) return null;
  return (
    <span
      className="ml-1.5 inline-flex min-w-4 items-center justify-center rounded-full bg-amber px-1 text-[0.625rem] leading-4 font-bold text-ink tabular"
      aria-label={t("{mentions} mentions", { mentions: alert.mentions })}
    >
      @{alert.mentions > 99 ? "99+" : alert.mentions}
    </span>
  );
}

/** The normal chat of one stream at a time, with a tab for each. Drag its handle to dock left, right, between streams or in a grid tile. */
function ChatTabs({
  slugs,
  dock,
  layout,
  style,
  chatWidth,
  split,
  gridRef,
  onDragWidth,
  onDragBetween,
  onCommitBetween,
  onResetBetween,
  onDragChatStart,
  onDragChatEnd,
}: {
  slugs: string[];
  dock: ChatDock;
  layout: MultiState["layout"];
  style: CSSProperties;
  chatWidth: number;
  split: Split;
  gridRef: React.RefObject<HTMLDivElement | null>;
  onDragWidth(width: number | null): void;
  onDragBetween(width: number, splitShare: number): void;
  onCommitBetween(width: number, splitShare: number): void;
  onResetBetween(): void;
  onDragChatStart(): void;
  onDragChatEnd(): void;
}) {
  const target = useMulti((s) => s.target);
  const active = target && slugs.includes(target) ? target : (slugs[0] ?? null);
  const activeTwitch = active && parseChannelKey(active).platform === "twitch" ? parseChannelKey(active).slug : null;
  const { identity } = useChannel(active && !activeTwitch ? active : "");
  const twitchChannelIdentity = useChannelIdentity(activeTwitch && active ? active : "");
  const feedBuffer = useFeedBuffer(active);
  useTabAlerts(slugs, active);
  // Like the channel page's chat: no card unless the viewer wants one, a grip on the edge, a hairline that lights up with it.
  const plain = useSettings((st) => !st.chatBackground);
  const [draggingEdge, setDraggingEdge] = useState<"left" | "right" | null>(null);
  const dragging = draggingEdge !== null;
  const colKey = layout === "focus" ? "focusCol" : "col";
  const drag = useRef<{
    edge: "left" | "right";
    startX: number;
    startWidth: number;
    leftPx: number;
    rightPx: number;
  } | null>(null);
  const lastResult = useRef<{ width: number; share: number }>({ width: chatWidth, share: split[colKey] });
  const isBetweenCols = dock === "between" && layout !== "stack";
  const showLeftHandle = dock === "right" || isBetweenCols;
  const showRightHandle = dock === "left" || isBetweenCols;
  const clamp = (value: number) => Math.round(Math.min(MAX_CHAT_WIDTH, window.innerWidth * 0.6, Math.max(MIN_CHAT_WIDTH, value)));

  const startResize = (edge: "left" | "right") => (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    const gridWidth = gridRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    // Inner width available to the two stream columns around the centered chat (padding + 2 grid gaps).
    const streamsTotal = Math.max(360, gridWidth - 2 * PAD_PX - 2 * GAP_PX - chatWidth);
    const share = split[colKey];
    drag.current = {
      edge,
      startX: event.clientX,
      startWidth: chatWidth,
      leftPx: streamsTotal * share,
      rightPx: streamsTotal * (1 - share),
    };
    lastResult.current = { width: chatWidth, share };
    setDraggingEdge(edge);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const dx = event.clientX - state.startX;
    if (isBetweenCols) {
      const [minShare, maxShare] = layout === "focus" ? [0.3, 0.9] : [0.15, 0.85];
      const next = resizeBetweenEdge({
        edge: state.edge,
        dx,
        leftPx: state.leftPx,
        chatPx: state.startWidth,
        rightPx: state.rightPx,
        minChat: MIN_CHAT_WIDTH,
        maxChat: MAX_CHAT_WIDTH,
        minShare,
        maxShare,
      });
      lastResult.current = { width: next.chatWidth, share: next.splitShare };
      onDragBetween(next.chatWidth, next.splitShare);
      return;
    }
    const delta = state.edge === "right" ? dx : -dx;
    const next = clamp(state.startWidth + delta);
    lastResult.current = { width: next, share: split[colKey] };
    onDragWidth(next);
  };

  const onPointerUp = () => {
    if (!drag.current) return;
    if (isBetweenCols) {
      onCommitBetween(lastResult.current.width, lastResult.current.share);
    } else {
      setChatWidth(lastResult.current.width);
      onDragWidth(null);
    }
    drag.current = null;
    setDraggingEdge(null);
  };

  const renderEdgeHandle = (edge: "left" | "right") => {
    const activeEdge = draggingEdge === edge;
    return (
      <div
        key={edge}
        role="separator"
        aria-orientation="vertical"
        aria-label={t("Resize chat")}
        title={t("Drag to resize · double-click to reset")}
        onPointerDown={startResize(edge)}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => (isBetweenCols ? onResetBetween() : setChatWidth(DEFAULT_CHAT_WIDTH))}
        className={cn(
          "peer group absolute inset-y-0 z-10 flex w-4 items-center justify-center",
          edge === "right" ? "-right-3" : "-left-3",
          activeEdge ? "cursor-grabbing" : "cursor-col-resize",
        )}
      >
        <span
          className={cn(
            "h-10 w-1 rounded-full bg-white/15 opacity-0 transition-[height,background-color,opacity] duration-300 ease-out-quick",
            "group-hover/chat:opacity-100 group-hover:h-16 group-hover:bg-signal",
            activeEdge && "h-16 bg-signal opacity-100",
          )}
        />
      </div>
    );
  };

  return (
    <div className="group/chat relative flex min-h-0 min-w-0" style={style}>
      {showLeftHandle && renderEdgeHandle("left")}
      {showRightHandle && renderEdgeHandle("right")}
      {plain && (showLeftHandle || showRightHandle) && (
        <>
          {showLeftHandle && (
            <div
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-y-[6%] -left-px w-px bg-gradient-to-b from-transparent to-transparent opacity-0 transition-[opacity,background-color] duration-300 group-hover/chat:opacity-100",
                draggingEdge === "left" ? "via-signal-line opacity-100" : "via-white/10",
              )}
            />
          )}
          {showRightHandle && (
            <div
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-y-[6%] -right-px w-px bg-gradient-to-b from-transparent to-transparent opacity-0 transition-[opacity,background-color] duration-300 group-hover/chat:opacity-100",
                draggingEdge === "right" ? "via-signal-line opacity-100" : "via-white/10",
              )}
            />
          )}
        </>
      )}
      <aside
        aria-label={t("Chat")}
        className={cn(
          "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden transition-[box-shadow,border-color] duration-150",
          !plain && "rounded-2xl ring-1 ring-white/[0.06] peer-hover:ring-signal-line",
          dragging && !plain && "ring-signal-line",
        )}
      >
        <div className="flex shrink-0 items-center gap-1 px-2 pt-1 pb-1">
          <span
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(CHAT_DOCK_TYPE, dock);
              event.dataTransfer.effectAllowed = "move";
              onDragChatStart();
            }}
            onDragEnd={onDragChatEnd}
            title={t("Drag to move chat left, right or between streams")}
            aria-label={t("Move chat")}
            className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded-md text-fog transition-colors hover:bg-white/[0.06] hover:text-paper active:cursor-grabbing"
          >
            <GripVertical className="size-3.5" />
          </span>
          <div role="tablist" aria-label={t("Chat of")} className="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
            {slugs.map((slug) => (
              <ChatTab key={slug} slug={slug} color={streamColor(slugs, slug)} selected={slug === active} />
            ))}
          </div>
        </div>
        {activeTwitch && (
          <div className="min-h-0 flex-1">
            <ChatPanel key={active} slug={active ?? ""} identity={twitchChannelIdentity} plain={plain} onHide={() => setChatHidden(true)} />
          </div>
        )}
        {active && !activeTwitch && (
          <div className="min-h-0 flex-1">
            {/* The socket belongs to the stream's feed, so changing tab does not disconnect anything. */}
            <ChatPanel
              key={active}
              slug={active}
              identity={identity}
              buffer={feedBuffer}
              plain={plain}
              onHide={() => setChatHidden(true)}
            />
          </div>
        )}
      </aside>
    </div>
  );
}

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Bell, Gem, Gift, LogOut, Search as SearchIcon, Settings as SettingsIcon } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { SideKickLogo } from "@/components/SideKickLogo";
import { useSession } from "@/features/auth/session";
import { useKicksBalance } from "@/features/chat/useKicksBalance";
import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { hotkeyParts, useHotkey, useHotkeyHint, type HotkeyId } from "@/app/hotkeys";
import { openSettings, setPaletteOpen } from "@/app/ui";
import { useNotifications } from "@/features/notifications/notifications";
import { useDailyReward } from "@/features/notifications/useDailyReward";
import { BIG_PICTURE_TABS, setBigPicture, tabIndexOf } from "./bigPicture";
import { BigPictureHub, type HubKind } from "./BigPictureHub";
import { t } from "@/i18n";
import { holeClip } from "@/features/player/videoHole";

/** A keyboard key: raised, with a darker bottom edge. */
const KEYCAP =
  "inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-seam-strong bg-raised px-1.5 font-sans text-xs leading-none font-semibold text-paper shadow-[inset_0_-2px_0_var(--color-seam-strong)]";

const ROUND = cn("flex size-11 items-center justify-center rounded-xl text-mist hover:text-paper", KEY_BASE, KEY_NEUTRAL);

/** Who is signed in, and the KICKs balance, at the right of the bar. */
function You({ onOpen }: { onOpen(): void }) {
  const user = useSession((s) => s.user);
  const balance = useKicksBalance();
  if (!user) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={t("Signed in as {name}", { name: user.name })}
      title={t("Profile")}
      className={cn("mr-3 flex h-11 items-center gap-3 rounded-xl py-1 pr-5 pl-1", KEY_BASE, KEY_NEUTRAL)}
    >
      <Avatar src={user.avatarUrl} name={user.name} size={36} />
      <span className="text-base font-semibold text-paper">{user.name}</span>
      {balance !== undefined && (
        <span className="flex items-center gap-1.5 font-mono text-sm text-signal tabular">
          <Gem className="size-4" />
          {balance.toLocaleString()}
        </span>
      )}
    </button>
  );
}

/** Home, Following, Browse: plain words, with a green line under the current one that glides to the next. */
function Tabs({ current }: { current: number }) {
  const navRef = useRef<HTMLElement>(null);
  const [line, setLine] = useState<{ left: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const link = navRef.current?.querySelectorAll<HTMLElement>("a")[current];
    setLine(link ? { left: link.offsetLeft, width: link.offsetWidth } : null);
  }, [current]);
  return (
    <nav ref={navRef} aria-label={t("Main")} className="relative flex items-center gap-8">
      {BIG_PICTURE_TABS.map((tab, i) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={i === current ? "page" : undefined}
          className={cn(
            "rounded-lg py-2.5 text-lg font-bold transition-colors",
            i === current ? "text-paper" : "text-fog hover:text-paper",
          )}
        >
          {t(tab.label)}
        </Link>
      ))}
      {line && (
        <span
          aria-hidden
          className="pointer-events-none absolute bottom-0 h-[3px] rounded-full bg-signal shadow-[0_0_12px_var(--color-signal)] transition-[left,width] duration-300 ease-[var(--ease-out-quick)]"
          style={line}
        />
      )}
    </nav>
  );
}

/** The tab bar of Big Picture: replaces the top bar and the sidebar. */
export function BigPictureBar() {
  const searchHint = useHotkeyHint("search");
  const searchKeys = useHotkey("search");
  const leaveHint = useHotkeyHint("bigPicture");
  const [location] = useLocation();
  const [hub, setHub] = useState<HubKind | null>(null);
  // The regular top bar is not shown here, so the bar keeps the daily reward watched and its alert coming.
  const reward = useDailyReward();
  const unread = useNotifications((s) => s.items.filter((n) => !n.read).length);
  const current = tabIndexOf(location);
  return (
    // The window has no frame: in a window (not fullscreen) the bar's empty spots move it.
    <header
      ref={holeClip}
      data-tauri-drag-region
      className="relative z-30 grid h-20 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-8 px-10"
    >
      <div className="flex items-center gap-10">
        <Link href="/" aria-label={t("SideKick home")} className="flex items-center rounded-lg">
          <SideKickLogo height={24} />
        </Link>
        <Tabs current={current} />
      </div>
      {/* The search, in the middle of the bar. Opening it unfolds the search screen out of this pill (BigPictureSearch). */}
      <button
        type="button"
        data-bp-search-pill
        aria-label={t("Search")}
        title={t("Search") + searchHint}
        onClick={() => setPaletteOpen(true)}
        className="flex h-12 w-[clamp(14rem,26vw,32rem)] items-center gap-3.5 rounded-xl bg-graphite px-5 text-left text-base text-fog ring-1 ring-white/[0.07] hover:text-paper hover:ring-white/20"
      >
        <SearchIcon className="size-5 shrink-0" />
        <span className="min-w-0 flex-1 truncate">{t("Search channels, streams, categories")}</span>
        {searchKeys && (
          <span className="flex shrink-0 gap-1" aria-hidden>
            {hotkeyParts(searchKeys).map((key) => (
              <kbd key={key} className={KEYCAP}>
                {key}
              </kbd>
            ))}
          </span>
        )}
      </button>
      <div className="flex items-center gap-3 justify-self-end">
        <You onOpen={() => setHub("profile")} />
        <button
          type="button"
          aria-label={t("Rewards")}
          title={t("Daily reward and rewards")}
          onClick={() => setHub("rewards")}
          className={cn(ROUND, "relative")}
        >
          <Gift className={cn("size-5", reward.anyClaimable && "text-signal", reward.claimed && !reward.anyClaimable && "opacity-60")} />
          {reward.anyClaimable && (
            <span className="absolute top-0.5 right-0.5 size-3 rounded-full bg-signal ring-2 ring-ink motion-safe:animate-[signal-pulse_1.6s_ease-in-out_infinite]" />
          )}
        </button>
        <button
          type="button"
          aria-label={t("Notifications")}
          title={t("Notifications")}
          onClick={() => setHub("notifications")}
          className={cn(ROUND, "relative")}
        >
          <Bell className="size-5" />
          {unread > 0 && (
            <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-md bg-signal px-1 text-xs font-bold text-signal-ink tabular ring-2 ring-ink">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </button>
        <button type="button" aria-label={t("Settings")} title={t("Settings")} onClick={() => openSettings()} className={ROUND}>
          <SettingsIcon className="size-5" />
        </button>
        {/* Set apart and named, so it is not pressed by mistake. */}
        <span aria-hidden className="mx-1 h-7 w-px bg-white/10" />
        <button
          type="button"
          aria-label={t("Leave Big Picture")}
          title={t("Leave Big Picture") + leaveHint}
          onClick={() => void setBigPicture(false)}
          className={cn(
            "flex h-11 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-mist hover:text-paper",
            KEY_BASE,
            KEY_NEUTRAL,
          )}
        >
          <LogOut className="size-[18px]" />
          {t("Leave")}
        </button>
      </div>
      {hub && <BigPictureHub kind={hub} onClose={() => setHub(null)} onOpen={setHub} />}
    </header>
  );
}

function Hint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <span className="flex gap-1">
        {keys.map((k) => (
          <kbd key={k} className={KEYCAP}>
            {k}
          </kbd>
        ))}
      </span>
      {t(label)}
    </span>
  );
}

type Place = "page" | "tile" | "hero" | "player" | "chat" | "typing" | "dialog";

/** Where the keyboard focus is, in the terms the hints speak. */
function placeOf(el: Element | null): Place {
  if (!(el instanceof HTMLElement)) return "page";
  if (el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName)) return el.closest('[data-bp-zone="chat"]') ? "typing" : "page";
  if (el.closest('[role="dialog"]')) return "dialog";
  if (el.closest('[data-bp-zone="chat"]')) return "chat";
  // The player's own box holds no <video> when mpv plays in it.
  if (
    el.closest("[data-player-controls], [data-player-top], [data-player-timeline]") ||
    el.matches("[data-bp-own-arrows]") ||
    el.querySelector(":scope > video, video")
  )
    return "player";
  if (el.closest('[aria-label="Spotlight"]')) return "hero";
  if (el.closest("main a[href], main [data-bp-round]")) return "tile";
  return "page";
}

const HINTS: Record<Place, [string[], string][]> = {
  page: [
    [["←", "↑", "↓", "→"], "Move"],
    [["Enter"], "Open"],
  ],
  tile: [
    [["←", "↑", "↓", "→"], "Move"],
    [["Enter"], "Watch"],
  ],
  hero: [
    [["Enter"], "Watch"],
    [["←", "→"], "Next stream"],
    [["↓"], "Your follows"],
  ],
  player: [
    [["Space"], "Pause"],
    [["←", "→"], "Rewind"],
    [["Ctrl", "↑", "↓"], "Volume"],
    [["↑"], "Timeline"],
    [["Tab"], "Chat"],
    [["H"], "All keys"],
  ],
  chat: [
    [["↑", "↓"], "Messages"],
    [["R", "C", "M"], "Reply · copy · mute"],
    [["Tab"], "Video"],
  ],
  typing: [
    [["Enter"], "Send"],
    [["Esc"], "Back to messages"],
  ],
  dialog: [
    [["←", "↑", "↓", "→"], "Move"],
    [["Enter"], "Choose"],
    [["Esc"], "Close"],
  ],
};

/** The hint of a shortcut that can be changed; nothing when it has no keys. */
function HotkeyHint({ id, label }: { id: HotkeyId; label: string }) {
  const keys = useHotkey(id);
  return keys && <Hint keys={hotkeyParts(keys)} label={label} />;
}

/** After this long without a key, the strip fades back so it does not take the eye. */
const HINTS_IDLE_MS = 4_000;

/** The strip along the bottom: the keys for where you are right now, fading back when you are not using them. */
export function BigPictureHints() {
  const [location] = useLocation();
  const onTab = tabIndexOf(location) >= 0;
  const [place, setPlace] = useState<Place>("page");
  const [awake, setAwake] = useState(true);

  useEffect(() => {
    let timer = window.setTimeout(() => setAwake(false), HINTS_IDLE_MS);
    const wake = () => {
      setAwake(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setAwake(false), HINTS_IDLE_MS);
    };
    const onFocus = () => setPlace(placeOf(document.activeElement));
    window.addEventListener("keydown", wake, true);
    window.addEventListener("focusin", onFocus);
    onFocus();
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", wake, true);
      window.removeEventListener("focusin", onFocus);
    };
  }, []);
  useEffect(() => setPlace(placeOf(document.activeElement)), [location]);

  const hints = HINTS[place];
  return (
    <footer
      className={cn(
        "flex h-14 shrink-0 items-center gap-8 border-t border-white/[0.06] bg-ink px-10 text-sm text-mist transition-opacity duration-500",
        awake ? "opacity-100" : "opacity-30",
      )}
    >
      {hints.map(([keys, label]) => (
        <Hint key={label} keys={keys} label={label} />
      ))}
      {place === "chat" && <HotkeyHint id="messageBox" label={t("Write")} />}
      {onTab && place !== "dialog" && <Hint keys={["Q", "E"]} label={t("Tabs")} />}
      {location !== "/" && place !== "typing" && place !== "dialog" && <Hint keys={["Esc"]} label={t("Back")} />}
      {place !== "typing" && <HotkeyHint id="search" label={t("Search")} />}
      <span className="ml-auto">
        <HotkeyHint id="bigPicture" label={t("Leave Big Picture")} />
      </span>
    </footer>
  );
}

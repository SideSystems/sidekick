import { lazy, Suspense, useEffect, useState } from "react";
import { LogIn } from "@/components/animate-ui/icons/log-in";
import { ArrowLeft, ArrowRight, Check, Link } from "lucide-react";
import { Search } from "@/components/animate-ui/icons/search";
import { useLocation } from "wouter";
import { Button } from "@/components/Button";
import { describeError } from "@/kick/errors";
import { useFinishSigningInHint } from "@/features/auth/kickSession";
import { cancelSignIn, signIn, useSession } from "@/features/auth/session";
import { KicksBalance } from "./KicksBalance";
import { DailyRewardButton, NotificationBell } from "@/features/notifications/TopBarExtras";
import { UpdateChip } from "@/features/updates/UpdateChip";
import { ServiceStatusChips } from "@/features/status/ServiceStatusChip";
import { DiscordButton } from "@/features/updates/DiscordWelcome";
import { TopBarPartnerBadge } from "@/features/partners/PartnerBadge";
import { SupportButton } from "@/features/supporters/SupportButton";
import { useSettings } from "@/features/settings/settings";
import { cn } from "@/lib/cn";
import { setPaletteOpen } from "./ui";
import { WindowControls } from "./WindowControls";
import { t } from "@/i18n";
import { KickMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import { holeClip } from "@/features/player/videoHole";
import { usePageUrl } from "@/features/channel/channelMediaQueries";
import { crumbsFor } from "./crumbs";
import { hotkeyParts, useHotkey, useHotkeyHint } from "./hotkeys";
import { useTabs } from "@/features/tabs/tabs";

const TabStrip = lazy(() => import("./TabStrip").then((m) => ({ default: m.TabStrip })));

/** A keyboard key: raised, with a darker bottom edge. */
const KEYCAP =
  "inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-seam-strong bg-raised px-1.5 font-sans text-[0.6875rem] leading-none font-semibold text-mist shadow-[inset_0_-1.5px_0_var(--color-seam-strong)]";

/** Back and forward: quiet until hovered, faded when there is nowhere to go. */
const NAV_BUTTON =
  "flex size-8 shrink-0 items-center justify-center rounded-lg text-mist transition-colors duration-150 hover:bg-hover hover:text-paper disabled:pointer-events-none disabled:opacity-35";

/**
 * The toolbar over the page, beside the sidebar: back and forward with where you are, search in the middle, the account on
 * the right (the account itself is at the foot of the sidebar). The window has no Windows frame, so this is also its title bar: any empty spot drags it, and it ends in the
 * window buttons.
 *
 * It fits its own width (the container `bar`, so the open sidebar counts too): the search shrinks first, then the chips on the right lose
 * their words, and at last the search is an icon. The left side always keeps room for its buttons.
 */
export function TopBar() {
  const tabbed = useTabs((s) => s.tabs.length > 1);
  const art = useSettings((s) => (s.themeArt ? s.theme : "kick"));
  const welcome = art === "gta6";
  return (
    // Above the page so the account menu can drop over it.
    <header ref={holeClip} className="@container/bar relative z-30 shrink-0">
      {/* Three columns keep the search centred while there is room for it. */}
      <div
        data-tauri-drag-region
        className={cn(
          "grid h-14 items-center gap-4 pr-3 @max-[900px]/bar:gap-2",
          // With panels the left column takes the room the search can spare.
          tabbed
            ? "grid-cols-[minmax(14rem,1fr)_minmax(2.25rem,400px)_max-content] @max-[1280px]/bar:grid-cols-[minmax(0,1fr)_2.25rem_max-content]"
            : "grid-cols-[minmax(11rem,1fr)_minmax(2.25rem,520px)_minmax(max-content,1fr)]",
          "@max-[900px]/bar:grid-cols-[minmax(0,1fr)_2.25rem_max-content]",
        )}
      >
        <History />
        <div className="@container/search min-w-0">
          <SearchButton
            // Over the Ghost of Tsushima theme's bright sky, or Metro 2039's fire.
            className={
              art === "tsushima" || art === "metro" ? "bg-ink/60 text-mist ring-white/[0.12] hover:bg-ink/80 hover:text-paper" : undefined
            }
          />
        </div>
        <div data-tauri-drag-region className="flex h-full items-center justify-end gap-2">
          {/* The GTA VI theme's Lucia and Jason, cut out (transparent), beside the search as the VI logo is on its other side; their shoulders fade out at the bottom. */}
          {welcome && (
            <img
              src="/themes/gta6/heads.webp"
              alt=""
              draggable={false}
              data-tauri-drag-region
              className="mr-auto hidden h-14 w-auto shrink-0 self-end [mask-image:linear-gradient(#000_88%,transparent)] @min-[1400px]/bar:block"
            />
          )}
          {/* The Doomsday theme's Doom in the same spot, cut out from the chest up; his crossed arms fade out at the bottom. */}
          {art === "doomsday" && (
            <img
              src="/themes/doomsday/doom.webp"
              alt=""
              draggable={false}
              data-tauri-drag-region
              className="mr-auto hidden h-14 w-auto shrink-0 self-end [mask-image:linear-gradient(#000_70%,transparent)] @min-[1400px]/bar:block"
            />
          )}
          <ServiceStatusChips />
          <UpdateChip />
          <TopBarPartnerBadge />
          <SupportButton />
          <span className="contents @max-[900px]/bar:hidden">
            <DiscordButton />
          </span>
          <Account />
          <WindowControls />
        </div>
      </div>
    </header>
  );
}

export function SearchButton({ className }: { className?: string }) {
  const searchKeys = useHotkey("search");
  return (
    <button
      type="button"
      onClick={() => setPaletteOpen(true)}
      aria-label={t("Search channels, streams, categories")}
      className={cn(
        "group flex h-9 w-full min-w-0 items-center gap-2.5 @max-[100px]/search:justify-center @max-[100px]/search:px-0 rounded-lg bg-white/[0.045] [view-transition-name:top-search] px-3.5 text-[0.8125rem] text-fog shadow-[inset_0_1px_0_rgb(255_255_255/0.05)] ring-1 ring-white/[0.07] transition-colors duration-150 hover:bg-white/[0.07] hover:text-mist",
        className,
      )}
    >
      <Search animateOnHover animateOnTap className="size-4 shrink-0 transition-colors group-hover:text-signal" />
      <span className="flex-1 truncate text-left @max-[100px]/search:hidden">{t("Search channels, streams, categories")}</span>
      {searchKeys && (
        <span className="flex items-center gap-1 @max-[340px]/search:hidden">
          {hotkeyParts(searchKeys).map((key) => (
            <kbd key={key} className={KEYCAP}>
              {key}
            </kbd>
          ))}
        </span>
      )}
    </button>
  );
}

/** The Navigation API (Chromium, so WebView2) knows whether there is a way back or forward; without it both stay enabled. */
type NavigationApi = EventTarget & { canGoBack: boolean; canGoForward: boolean };
const navigation = (window as Window & { navigation?: NavigationApi }).navigation;

export function HistoryButtons() {
  const backHint = useHotkeyHint("back");
  const forwardHint = useHotkeyHint("forward");
  const [, rerender] = useState(0);
  useEffect(() => {
    if (!navigation) return;
    const update = () => rerender((n) => n + 1);
    navigation.addEventListener("currententrychange", update);
    return () => navigation.removeEventListener("currententrychange", update);
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => history.back()}
        disabled={navigation ? !navigation.canGoBack : false}
        aria-label={t("Back")}
        title={t("Back") + backHint}
        className={NAV_BUTTON}
      >
        <ArrowLeft className="size-[17px]" />
      </button>
      <button
        type="button"
        onClick={() => history.forward()}
        disabled={navigation ? !navigation.canGoForward : false}
        aria-label={t("Forward")}
        title={t("Forward") + forwardHint}
        className={NAV_BUTTON}
      >
        <ArrowRight className="size-[17px]" />
      </button>
    </>
  );
}

function History() {
  return (
    <div data-tauri-drag-region className="flex h-full min-w-0 items-center gap-0.5 overflow-hidden">
      <HistoryButtons />
      <Where />
    </div>
  );
}

/** Where you are: the open panels, or the page's name. */
export function Where() {
  const [location] = useLocation();
  const crumbs = crumbsFor(location);
  const tabbed = useTabs((s) => s.tabs.length > 1);
  const art = useSettings((s) => (s.themeArt ? s.theme : "kick"));
  const welcome = art === "gta6";
  return (
    <>
      {/* Two panels or more: the strip takes the place of the page's name (and the theme's logo beside it). */}
      {tabbed ? (
        <Suspense fallback={null}>
          <TabStrip />
        </Suspense>
      ) : (
        <>
          <nav
            data-tauri-drag-region
            aria-label={t("You are here")}
            className="ml-2 flex min-w-0 items-center gap-1.5 overflow-hidden text-[0.8125rem] font-medium text-fog"
          >
            <PageMark location={location} />
            {crumbs.map((crumb, i) => (
              <span key={i} data-tauri-drag-region className={i === crumbs.length - 1 ? "truncate font-semibold text-paper" : "shrink-0"}>
                {i > 0 && <span className="mr-1.5 text-seam-strong">/</span>}
                {crumb}
              </span>
            ))}
          </nav>
          <CopyPageLink location={location} />
          {/* Pushed to the column's far edge, beside the search; it goes first when the window gets narrow. */}
          {welcome && (
            <img
              src="/themes/gta6/vi.webp"
              alt=""
              draggable={false}
              data-tauri-drag-region
              className="ml-auto hidden h-9 w-auto shrink-0 pl-4 @min-[1400px]/bar:block"
            />
          )}
          {/* The Doomsday theme's title in the same spot: the film's logo without the studio line (public/themes/doomsday/title.webp). */}
          {art === "doomsday" && (
            <img
              src="/themes/doomsday/title.webp"
              alt=""
              draggable={false}
              data-tauri-drag-region
              className="ml-auto hidden h-11 w-auto shrink-0 pl-4 drop-shadow-[0_2px_10px_rgb(0_0_0/0.8)] @min-[1400px]/bar:block"
            />
          )}
          {/* The Ghost of Tsushima theme's logo in the same spot, on every page but Home, which has it big. */}
          {art === "tsushima" && location !== "/" && (
            <img
              src="/themes/tsushima/title.webp"
              alt=""
              draggable={false}
              data-tauri-drag-region
              className="ml-auto hidden h-9 w-auto shrink-0 pl-4 @min-[1400px]/bar:block"
            />
          )}
          {/* The Metro 2039 theme's logo likewise; Home has it in its key art. */}
          {art === "metro" && location !== "/" && (
            <img
              src="/themes/metro/title.webp"
              alt=""
              draggable={false}
              data-tauri-drag-region
              className="ml-auto hidden h-8 w-auto shrink-0 pl-4 drop-shadow-[0_2px_10px_rgb(0_0_0/0.8)] @min-[1400px]/bar:block"
            />
          )}
        </>
      )}
    </>
  );
}

/** The platform's mark before a channel's name: Kick's green K or Twitch's glyph. */
function PageMark({ location }: { location: string }) {
  const [, first, slug] = location.split("/");
  if (!slug) return null;
  if (first === "c") return <KickMark className="h-3 w-auto shrink-0 fill-[#53FC18]" />;
  if (first === "t") return <SocialIcon platform="twitch" className="size-3.5 shrink-0 text-[#a970ff]" />;
  return null;
}

/** Beside the channel's name: copies its kick.com link (the video's, on a video), and shows a tick for a moment once it is copied. */
function CopyPageLink({ location }: { location: string }) {
  const url = usePageUrl(location);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_500);
    return () => clearTimeout(timer);
  }, [copied]);
  if (!url) return null;
  return (
    <button
      type="button"
      onClick={() =>
        void navigator.clipboard.writeText(url).then(
          () => setCopied(true),
          () => undefined,
        )
      }
      aria-label={t("Copy link")}
      title={copied ? t("Link copied") : `${t("Copy link")} · ${url}`}
      className="ml-1 flex size-6 shrink-0 items-center justify-center rounded-md text-fog transition-colors duration-150 hover:bg-hover hover:text-paper"
    >
      {copied ? <Check className="size-3.5 text-signal" /> : <Link className="size-3.5" />}
    </button>
  );
}

export function Account() {
  const finishHint = useFinishSigningInHint("");
  const phase = useSession((s) => s.phase);
  const user = useSession((s) => s.user);
  const error = useSession((s) => s.error);

  if (phase === "signed_in" && user) {
    return (
      <>
        <KicksBalance />
        <DailyRewardButton />
        <NotificationBell />
      </>
    );
  }
  if (phase === "signing_in") {
    return (
      <div className="flex items-center gap-2 text-xs text-fog">
        <span className="size-3 animate-spin rounded-full border-[1.5px] border-seam-strong border-t-signal" />
        <span className="truncate @max-[1100px]/bar:max-w-36" title={finishHint}>
          {finishHint}
        </span>
        <Button size="sm" variant="ghost" onClick={cancelSignIn}>
          {t("Cancel")}
        </Button>
      </div>
    );
  }
  if (phase === "restoring") {
    return (
      <span className="text-xs text-amber" title={error ? describeError(error) : undefined}>
        {t("Reconnecting session…")}
      </span>
    );
  }
  return (
    <div className="flex items-center gap-3">
      {error && (
        <span className="max-w-[280px] truncate text-xs text-alert @max-[1100px]/bar:max-w-24" title={describeError(error)}>
          {describeError(error)}
        </span>
      )}
      <Button size="sm" variant="primary" onClick={() => void signIn()}>
        <LogIn animateOnHover animateOnTap className="size-3.5" />
        {t("Sign in")}
      </Button>
    </div>
  );
}

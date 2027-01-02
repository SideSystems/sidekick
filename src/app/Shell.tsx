import { Route, Router, Switch, useLocation } from "wouter";
import { restoreTwitchSession } from "@/platforms/twitch/session";
import { channelKey } from "@/lib/channelKey";
import { useTwitchFollowSync } from "@/features/library/useTwitchFollowSync";
import { clearTwitchSynced } from "@/features/library/library";
import { useHashLocation } from "wouter/use-hash-location";
import { cn } from "@/lib/cn";
import { logInfo } from "@/lib/logger";
import { lazy, Suspense, useEffect } from "react";
import { useSession } from "@/features/auth/session";
import { useKickSession } from "@/features/auth/kickSession";
import { openSettings, useChromeHidden, useSettingsDialog, useUi } from "./ui";
import { useBigPicture } from "@/features/bigpicture/bigPicture";
import { Rail } from "./Rail";
import { TopBar } from "./TopBar";
import { warmPage } from "./warmPage";
import { SidePanel } from "./side/SidePanel";
import { SideTopBar } from "./side/SideTopBar";
import { sideNav, watchSideClicks } from "./side/sideMotion";
import { usePageTint, useSideTheme } from "./side/sideTheme";
import { ThemeSky } from "./ThemeSky";
import { Lightning } from "./DoomsdayStorm";
import { useGlobalShortcuts } from "./useGlobalShortcuts";
import { HomePage } from "@/features/home/HomePage";
import { KickFollowSync } from "@/features/library/KickFollowSync";
import { useLiveFollows } from "@/features/library/useLiveFollows";
import { useLiveNotifications } from "@/features/library/useLiveNotifications";
import { usePartnersSync } from "@/features/partners/partners";
import { useSideKickBadgesSync } from "@/features/badges/sidekickBadges";
import { useSupportersSync } from "@/features/supporters/supporters";
import { useUserRealtime } from "@/features/notifications/useUserRealtime";
import { PlayerHost } from "@/features/player/PlayerHost";
import { TwitchDropCollector } from "@/features/rewards/TwitchDropCollector";
import { ChatKeeper } from "@/features/chat/ChatKeeper";
import { RaidPrompt } from "@/features/channel/RaidPrompt";
import { SongBar, useSongOverStream } from "@/features/chat/SongBar";
import { closeSong } from "@/features/chat/songPlayer";
import { OverlayMediaLightbox } from "@/features/chat/ChatLinks";
import { NotificationToasts } from "@/features/notifications/TopBarExtras";
import { useRewardReveal } from "@/features/rewards/revealStore";
import { useClipCreator } from "@/features/clips/clipEditorStore";
import { ClipDownloadToast } from "@/features/clips/ClipDownloadToast";
import { useSignInWelcome } from "@/features/auth/welcomeStore";
import { checkWhatsNew, useWhatsNew } from "@/features/updates/whatsNew";
import { GuideDialog } from "@/features/guides/GuideDialog";
import { DiscordWelcome } from "@/features/updates/DiscordWelcome";
import { PartnerWizard } from "@/features/partners/PartnerWizard";
import { checkOnboarding, useOnboarding } from "@/features/onboarding/onboarding";
import { closeMiniPlayer } from "@/features/player/miniPlayer";
import { CloseDialog } from "@/features/window/CloseDialog";
import { CopiedLinkBubble } from "@/components/CopiedBubble";
import { RateLimitToast } from "@/features/status/RateLimitToast";
import { SessionLostToast } from "@/features/auth/SessionLostToast";
import { checkLanguageDialog, useLanguageDialog } from "@/features/settings/languageChoice";
import { useWindowHidden, watchWindow } from "@/features/window/windowState";
import { holeClip } from "@/features/player/videoHole";
import { followLocation, watchTabClicks } from "@/features/tabs/tabs";
import { LazyOverlayHost } from "./lazyOverlays";

// Pages and heavy dialogs load on demand (ChannelPage is also hover-prefetched on stream links).
const ChannelPage = warmPage(() => import("@/features/channel/ChannelPage").then((m) => ({ default: m.ChannelPage })));
const CategoryPage = warmPage(() => import("@/features/categories/CategoryPage").then((m) => ({ default: m.CategoryPage })));
const BigPictureBar = lazy(() => import("@/features/bigpicture/BigPictureChrome").then((m) => ({ default: m.BigPictureBar })));
const BigPictureHints = lazy(() => import("@/features/bigpicture/BigPictureChrome").then((m) => ({ default: m.BigPictureHints })));
const BigPictureChoice = lazy(() => import("@/features/bigpicture/BigPictureChoice").then((m) => ({ default: m.BigPictureChoice })));
const CommandPalette = lazy(() => import("@/features/search/CommandPalette").then((m) => ({ default: m.CommandPalette })));
const SettingsDialog = lazy(() => import("@/features/settings/SettingsDialog").then((m) => ({ default: m.SettingsDialog })));
const RewardReveal = lazy(() => import("@/features/rewards/CaseOpening").then((m) => ({ default: m.RewardReveal })));
const ClipCreator = lazy(() => import("@/features/clips/ClipCreator").then((m) => ({ default: m.ClipCreator })));
const SignInWelcome = lazy(() => import("@/features/auth/SignInWelcome").then((m) => ({ default: m.SignInWelcome })));
const WhatsNewDialog = lazy(() => import("@/features/updates/WhatsNewDialog").then((m) => ({ default: m.WhatsNewDialog })));
const OnboardingDialog = lazy(() => import("@/features/onboarding/OnboardingDialog").then((m) => ({ default: m.OnboardingDialog })));
const LanguageDialog = lazy(() => import("@/features/settings/LanguageDialog").then((m) => ({ default: m.LanguageDialog })));
const VideoPage = warmPage(() => import("@/features/channel/VideoPage").then((m) => ({ default: m.VideoPage })));
const ModDashboardPage = lazy(() => import("@/features/moddash/ModDashboardPage").then((m) => ({ default: m.ModDashboardPage })));
const FollowingPage = warmPage(() => import("@/features/following/FollowingPage").then((m) => ({ default: m.FollowingPage })));
const ReelsPage = warmPage(() => import("@/features/reels/ReelsPage").then((m) => ({ default: m.ReelsPage })));
const MultiStreamPage = warmPage(() => import("@/features/multistream/MultiStreamPage").then((m) => ({ default: m.MultiStreamPage })));
const BrowsePage = warmPage(() => import("@/features/categories/BrowsePage").then((m) => ({ default: m.BrowsePage })));
const EventsPage = warmPage(() => import("@/features/events/EventsPage").then((m) => ({ default: m.EventsPage })));
const EventPage = lazy(() => import("@/features/events/EventPage").then((m) => ({ default: m.EventPage })));
const DropsPage = lazy(() => import("@/features/rewards/DropsPage").then((m) => ({ default: m.DropsPage })));
const SubscriptionsPage = lazy(() => import("@/features/rewards/SubscriptionsPage").then((m) => ({ default: m.SubscriptionsPage })));
const TwitchChannelPage = warmPage(() => import("@/features/channel/TwitchChannelPage").then((m) => ({ default: m.TwitchChannelPage })));
const WrappedPage = lazy(() => import("@/features/wrapped/WrappedPage").then((m) => ({ default: m.WrappedPage })));
const SupportPage = warmPage(() => import("@/features/supporters/SupportPage").then((m) => ({ default: m.SupportPage })));
const PartnersPage = warmPage(() => import("@/features/partners/PartnersPage").then((m) => ({ default: m.PartnersPage })));
const AllPartnersPage = lazy(() => import("@/features/partners/AllPartnersPage").then((m) => ({ default: m.AllPartnersPage })));
const DashboardPage = lazy(() => import("@/features/partners/dashboard/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const CollectiblesPage = lazy(() => import("@/features/rewards/CollectiblesPage").then((m) => ({ default: m.CollectiblesPage })));

/** The pages one click away, the likeliest first. */
const WARM_PAGES = [
  ChannelPage,
  TwitchChannelPage,
  BrowsePage,
  CategoryPage,
  FollowingPage,
  VideoPage,
  MultiStreamPage,
  ReelsPage,
  EventsPage,
  PartnersPage,
];

export function Shell() {
  const hidden = useWindowHidden((s) => s.hidden);
  useEffect(() => watchWindow(), []);
  useEffect(() => void restoreTwitchSession().then((r) => r === "none" && clearTwitchSynced()), []);
  useTwitchFollowSync();
  useSongOverStream();
  // In the tray nothing plays and nothing draws: the whole window is taken down (the stream, the chat connection, every timer
  // and animation in it) and put back at the same address when it is shown. The go-live alerts and the follow sync stay.
  useEffect(() => {
    if (!hidden) return;
    closeMiniPlayer();
    closeSong();
  }, [hidden]);
  // Run startup dialog checks via lightweight store modules so dialog UI chunks load only when actually opened.
  useEffect(() => {
    void checkWhatsNew();
    void checkOnboarding();
    void checkLanguageDialog();
    // Off the boot path but ready before a click: channels also open from the jump list, links and resume, with no hover to prefetch.
    // A timeout, not requestIdleCallback: WebKitGTK (Linux) has none.
    const warm = setTimeout(() => {
      void import("@/features/player/NativePlayer");
      // One after another, so they never hold up what the user is doing. A page that fails here loads when it is opened.
      void WARM_PAGES.reduce((before, page) => before.then(page.warm).catch(() => undefined), Promise.resolve());
    }, 2_000);
    return () => clearTimeout(warm);
  }, []);
  return (
    <Router hook={useHashLocation} aroundNav={sideNav}>
      <LiveNotifications />
      <KickFollowSync />
      {hidden ? null : <Frame />}
      <LazyShellDialogs />
      <LazyOverlayHost />
      <PartnerWizard />
      <DiscordWelcome />
      <GuideDialog />
      <CloseDialog />
    </Router>
  );
}

/** Mounts heavy shell dialogs lazily only when their store flag turns on. */
function LazyShellDialogs() {
  const paletteOpen = useUi((s) => s.paletteOpen);
  const bigPictureChoice = useUi((s) => s.bigPictureChoice);
  const signInName = useSignInWelcome((s) => s.name);
  const whatsNewOpen = useWhatsNew((s) => s.releases !== null);
  const onboardingOpen = useOnboarding((s) => s.open);
  const languageOpen = useLanguageDialog((s) => s.open);
  return (
    <Suspense fallback={null}>
      {paletteOpen && <CommandPalette />}
      {bigPictureChoice && <BigPictureChoice />}
      {signInName && <SignInWelcome />}
      {whatsNewOpen && <WhatsNewDialog />}
      {onboardingOpen && <OnboardingDialog />}
      {languageOpen && <LanguageDialog />}
    </Suspense>
  );
}

/** Mounts heavy frame modals lazily only when opened. */
function LazyFrameModals() {
  const settingsOpen = useSettingsDialog((s) => s.tab !== null);
  const rewardOpen = useRewardReveal((s) => s.phase !== "closed");
  const clipOpen = useClipCreator((s) => s.slug !== null);
  return (
    <Suspense fallback={null}>
      {settingsOpen && <SettingsDialog />}
      {rewardOpen && <RewardReveal />}
      {clipOpen && <ClipCreator />}
    </Suspense>
  );
}

/** Where the user went and whether they were signed in: the thread a report is read along (no chat text, no tokens). */
function useActivityLog(location: string): void {
  const phase = useSession((s) => s.phase);
  const kickSession = useKickSession((s) => s.status);
  useEffect(() => logInfo(`nav: ${location}`), [location]);
  useEffect(() => logInfo(`session: app=${phase} kick.com=${kickSession}`), [phase, kickSession]);
}

/** Floating layout: rail and top bar sit on the backdrop, pages float in panels. */
function Frame() {
  const [location] = useLocation();
  useActivityLog(location);
  useEffect(() => followLocation(location), [location]);
  useEffect(() => watchTabClicks(), []);
  // The live view and a recording page (theatre, shortcuts).
  const onStreamPage = (location.startsWith("/c/") || location.startsWith("/t/")) && !location.endsWith("/mod");
  const bigPicture = useUi((s) => s.bigPicture);
  // Big Picture keeps its own bar on a recording page.
  const chromeHidden = useChromeHidden(onStreamPage && !(bigPicture && location.includes("/videos/")));
  const side = useSideTheme();
  usePageTint(location);
  useEffect(() => watchSideClicks(), []);
  useGlobalShortcuts(onStreamPage);
  useBigPicture();

  return (
    // The sidebar runs the full height; the toolbar sits beside it, over the page, as in the window's title bar.
    // No ground of its own: it lies on the way to the native player's video, so the ink is a layer under everything that leaves
    // the video showing through (videoHole.ts). All of it is cut around the player of an overlay (a clip); its own players it holds.
    <div ref={holeClip} data-hole-path className="relative isolate flex h-full flex-col">
      <div ref={holeClip} aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-ink" />
      {!chromeHidden && !bigPicture && <ThemeSky />}
      {!chromeHidden && !bigPicture && <Lightning />}
      <div className="flex min-h-0 flex-1">
        {!chromeHidden && !bigPicture && !side && <Rail />}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {!chromeHidden &&
            (bigPicture ? (
              <Suspense fallback={null}>
                <BigPictureBar />
              </Suspense>
            ) : side ? (
              <SideTopBar />
            ) : (
              <TopBar />
            ))}
          <div className="flex min-h-0 flex-1">
            {side && !chromeHidden && !bigPicture && <SidePanel />}
            <main className={cn("min-h-0 min-w-0 flex-1", !chromeHidden && (bigPicture ? "px-6 pb-4" : side ? "px-3 pb-3" : "pr-3 pb-3"))}>
              {/* Keyed by route: each page fades in on navigation. */}
              {/* Under the mini player, cut around its video; no fade-in while that video is drawn under the page (index.css). */}
              {/* The SIDEKICK theme moves between pages by itself (sideMotion.ts). */}
              <div
                key={location}
                ref={holeClip}
                data-hole-still
                data-side-page
                className={cn("h-full", !side && "motion-safe:animate-[page-in_150ms_var(--ease-out-quick)]")}
              >
                <Suspense fallback={null}>
                  <Switch>
                    <Route path="/" component={HomePage} />
                    <Route path="/following" component={FollowingPage} />
                    <Route path="/multi" component={MultiStreamPage} />
                    <Route path="/reels" component={ReelsPage} />
                    <Route path="/browse" component={BrowsePage} />
                    <Route path="/events" component={EventsPage} />
                    <Route path="/events/:slug">{(params) => <EventPage key={params.slug} slug={params.slug} />}</Route>
                    <Route path="/support" component={SupportPage} />
                    <Route path="/partners" component={PartnersPage} />
                    <Route path="/partners/all" component={AllPartnersPage} />
                    <Route path="/dashboard/:slug?">{(params) => <DashboardPage slug={params.slug} />}</Route>
                    <Route path="/drops/:platform?" component={DropsPage} />
                    <Route path="/subscriptions" component={SubscriptionsPage} />
                    <Route path="/collectibles" component={CollectiblesPage} />
                    <Route path="/wrapped" component={WrappedPage} />
                    <Route path="/category/:slug">{(params) => <CategoryPage key={params.slug} slug={params.slug} />}</Route>
                    <Route path="/settings" component={SettingsRedirect} />
                    <Route path="/c/:slug">{(params) => <ChannelPage key={params.slug} slug={params.slug} />}</Route>
                    <Route path="/t/:login">{(params) => <TwitchChannelPage key={params.login} login={params.login} />}</Route>
                    <Route path="/c/:slug/mod">{(params) => <ModDashboardPage key={params.slug} slug={params.slug} />}</Route>
                    <Route path="/t/:login/videos/:id">
                      {(params) => <VideoPage key={params.id} slug={channelKey("twitch", params.login)} id={params.id} />}
                    </Route>
                    <Route path="/c/:slug/videos/:id">{(params) => <VideoPage key={params.id} slug={params.slug} id={params.id} />}</Route>
                    <Route>
                      <HomePage />
                    </Route>
                  </Switch>
                </Suspense>
              </div>
            </main>
          </div>
        </div>
      </div>
      <SongBar />
      {bigPicture && !chromeHidden && (
        <Suspense fallback={null}>
          <BigPictureHints />
        </Suspense>
      )}
      <PlayerHost />
      <TwitchDropCollector />
      <ChatKeeper />
      <RaidPrompt />
      <OverlayMediaLightbox />
      <LazyFrameModals />
      <NotificationToasts />
      <ClipDownloadToast />
      <RateLimitToast />
      <SessionLostToast />
      <CopiedLinkBubble />
    </div>
  );
}

/** Settings are a dialog now; an old /settings link opens it over Home. */
function SettingsRedirect() {
  const [, navigate] = useLocation();
  useEffect(() => {
    openSettings();
    navigate("/", { replace: true });
  }, [navigate]);
  return null;
}

/** Isolated so poll results re-render only this null component, not the shell. */
function LiveNotifications() {
  const { snapshot } = useLiveFollows();
  useLiveNotifications(snapshot);
  usePartnersSync();
  useSideKickBadgesSync();
  useSupportersSync();
  // Here and not in the frame: the go-live alerts keep coming while the window sits in the tray.
  useUserRealtime();
  return null;
}

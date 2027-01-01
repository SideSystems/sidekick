import { lazy, Suspense, useEffect, useState } from "react";
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Button } from "@/components/Button";
import { ErrorScene } from "@/components/ErrorScene";
import { TooltipLayer } from "./TooltipLayer";
import { describeError, toKickError } from "@/kick/errors";
import { bootSession, handleUnauthorized, useSession } from "@/features/auth/session";
import { loadKickLoginAvailable, loadKickSession, markKickSessionExpired } from "@/features/auth/kickSession";
import { loadLibrary } from "@/features/library/library";
import { MoveToast } from "@/features/sidepicker/MoveToast";
import { loadSidePicker } from "@/features/sidepicker/store";
import { loadFavorites } from "@/features/library/favorites";
import { loadSearchHistory } from "@/features/search/searchHistory";
import { loadChatPrefs } from "@/features/chat/chatPrefs";
import { loadPunishmentLog } from "@/features/chat/punishmentLog";
import { loadModDashLayout } from "@/features/moddash/modDashLayout";
import { loadEmoteUsage } from "@/features/emotes/emoteUsage";
import { loadSettings, useSettings } from "@/features/settings/settings";
import { finishPersistedPreload, preloadPersisted } from "@/lib/persist";
import { setLanguage } from "@/i18n";
import { loadNotifications } from "@/features/notifications/notifications";
import { startUpdateWatcher } from "@/features/updates/updates";
import { startServiceStatus } from "@/features/status/serviceStatus";
import { startTelemetry } from "@/features/telemetry/telemetry";
import { resumeAfterUpdate } from "@/features/updates/resumeAfterUpdate";
import { popoutChatSlug, watchChatPopout } from "@/features/chat/chatPopout";
import { isSideChatWindow } from "@/features/sidechat/sidechat";
import { pipWindowSlug } from "@/features/multistream/pip";
import { useAppearance } from "./appearance";
// Eager: the main window draws it first, and a lazy chunk here put a second download after the entry (measured ~240 ms later splash).
import { Shell } from "./Shell";
import { clipWindowId, watchOpenChannel } from "./openInApp";
import { startJumpList } from "./jumpList";
import { openInTab, restoreTabs, switchTab, useTabs } from "@/features/tabs/tabs";
import { channelHref } from "@/lib/channelKey";
import { openChannelInApp } from "@/features/chat/ChannelLinkCard";
import { logToFile } from "@/lib/logger";
import { dismissSplash } from "./splash";
import { t } from "@/i18n";

const loadSetupScreen = () => import("@/features/auth/SetupScreen");
const loadChatPopoutWindow = () => import("@/features/chat/ChatPopoutWindow");
const loadSideChatWindow = () => import("@/features/sidechat/SideChatWindow");
const loadPipWindow = () => import("@/features/multistream/PipWindow");
const loadClipWindow = () => import("@/features/channel/ClipWindow");

const SetupScreen = lazy(() => loadSetupScreen().then((m) => ({ default: m.SetupScreen })));
const ChatPopoutWindow = lazy(() => loadChatPopoutWindow().then((m) => ({ default: m.ChatPopoutWindow })));
const SideChatWindow = lazy(() => loadSideChatWindow().then((m) => ({ default: m.SideChatWindow })));
const PipWindow = lazy(() => loadPipWindow().then((m) => ({ default: m.PipWindow })));
const ClipWindow = lazy(() => loadClipWindow().then((m) => ({ default: m.ClipWindow })));

/** Preloads only the lazy root chunk this window will mount, in parallel with boot IPCs, so Suspense never flashes blank. */
function preloadActiveRoot(): Promise<unknown> {
  if (SIDECHAT) return loadSideChatWindow();
  if (PIP) return loadPipWindow();
  if (CLIP) return loadClipWindow();
  if (POPOUT_CHAT) return loadChatPopoutWindow();
  return Promise.resolve();
}

/** Dismisses the index.html splash only once the Suspense boundary around the active root has resolved and committed. */
function SplashRelease() {
  useEffect(() => {
    dismissSplash();
  }, []);
  return null;
}

/**
 * A channel from another window, or from the taskbar's jump list: that one in a new panel in front, when SideKick was running or
 * came back with its panels, so none of those is replaced.
 */
function openChannel(key: string, tab: boolean, atStart: boolean): void {
  const restored = atStart && useTabs.getState().tabs.length > 1;
  if (!tab && !restored) return openChannelInApp(key);
  // `<key>`, `<key>/videos/<id>?t=<s>` or `<key>?rewind=<ms>`: a panel's page has no query.
  const page = key.split("?")[0]!;
  const [channel, ...rest] = page.split("/");
  const path = [channelHref(channel!), ...rest].join("/");
  openInTab(path);
  const opened = useTabs.getState().tabs.find((t) => t.path === path);
  if (opened) switchTab(opened.id);
  // The moment in the recording or the live stream, in the panel now in front.
  if (page !== key) openChannelInApp(key);
}

const MAX_RETRY_DELAY_MS = 30_000;
/** Each waits the cooldown left plus jitter, so this covers about a minute of Kick limiting. */
const RATE_LIMIT_RETRIES = 12;

/** Set when this window is the popped-out chat: it shows only that channel's chat. */
const POPOUT_CHAT = popoutChatSlug();

/** Set when this window is SideChat, the streamer's own chat. */
const SIDECHAT = isSideChatWindow();

/** Set when this window is a multistream stream in a window of its own. */
const PIP = pipWindowSlug();

/** Set when this window plays a clip opened from a chat window. */
const CLIP = clipWindowId();
/** Any window but the main one. */
const SIDE_WINDOW = Boolean(POPOUT_CHAT || SIDECHAT || PIP || CLIP);

async function noticeLostSession(error: unknown): Promise<void> {
  if (toKickError(error).kind === "web_session_required") markKickSessionExpired();
  // Session ended server-side: fall back to public data (app token) once.
  if (toKickError(error).kind === "unauthorized" && (await handleUnauthorized())) {
    void queryClient.invalidateQueries({ type: "active" });
  }
}

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError: (error) => void noticeLostSession(error) }),
  mutationCache: new MutationCache({ onError: (error) => void noticeLostSession(error) }),
  defaultOptions: {
    queries: {
      // Refetching every stale query on Alt-Tab creates a burst of Kick requests at once; polls and sockets keep data fresh.
      refetchOnWindowFocus: false,
      // A 429 gets more tries: the backend's cooldown refuses at once, so four would be spent in seconds while Kick limits for longer.
      retry: (failureCount, error) =>
        toKickError(error).kind === "rate_limited" ? failureCount < RATE_LIMIT_RETRIES : toKickError(error).isTransient && failureCount < 4,
      retryDelay: (attempt, error) => {
        const retryAfter = toKickError(error).retryAfterSecs;
        // Jitter: every query that waited for the same cooldown would otherwise go out in the same instant.
        return retryAfter ? retryAfter * 1000 + Math.random() * 3000 : Math.min(MAX_RETRY_DELAY_MS, 1000 * 2 ** attempt);
      },
    },
  },
});

async function boot(): Promise<void> {
  // Single IPC read of app-state.json + start auth_status/restore and the active root chunk in parallel.
  const rootChunk = preloadActiveRoot();
  const sessionBoot = bootSession();
  await preloadPersisted();
  // Critical state needed for first render; secondary chat/mod stores hydrate immediately after in the same snapshot.
  await Promise.all([
    loadSettings(),
    loadLibrary(),
    loadFavorites(),
    loadKickLoginAvailable(),
    loadKickSession(),
    loadNotifications(),
    // One after the other: both set the first page, and the front panel is that same page.
    SIDE_WINDOW ? Promise.resolve() : resumeAfterUpdate().then(restoreTabs),
    sessionBoot,
    rootChunk,
  ]);
  void Promise.all([
    loadEmoteUsage(),
    loadChatPrefs(),
    loadPunishmentLog(),
    loadModDashLayout(),
    loadSidePicker(),
    loadSearchHistory(),
  ]).finally(finishPersistedPreload);
}

export function App() {
  const phase = useSession((s) => s.phase);
  // The texts ask for the language as they are drawn, so it is set before anything is; changing it remounts what follows.
  const language = useSettings((s) => s.language);
  setLanguage(language);
  const [bootDone, setBootDone] = useState(false);
  const [bootError, setBootError] = useState<unknown>(null);
  useAppearance(bootDone);

  const start = () => {
    setBootError(null);
    setBootDone(false);
    boot()
      .then(() => setBootDone(true))
      .catch((error: unknown) => {
        logToFile("error", "could not start:", error);
        setBootError(error);
      });
  };
  useEffect(start, []);
  const ready = bootDone && phase !== "booting";
  // Stagger non-critical background checks slightly so above-the-fold Home queries don't contend with them on launch.
  useEffect(() => {
    if (!ready || SIDE_WINDOW) return;
    let stop: (() => void) | undefined;
    const timer = setTimeout(() => {
      const a = startTelemetry();
      const b = startUpdateWatcher();
      const c = startServiceStatus();
      const d = startJumpList();
      stop = () => {
        a?.();
        b?.();
        c?.();
        d?.();
      };
    }, 1500);
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, [ready]);
  useEffect(() => (SIDE_WINDOW ? undefined : watchChatPopout()), []);
  // Channels opened from SideChat or the popped-out chat; once started, so the page they open is not replaced by the first one.
  useEffect(() => (!ready || SIDE_WINDOW ? undefined : watchOpenChannel(openChannel)), [ready]);

  // Dismiss splash immediately only on bootError; normal boots dismiss via <SplashRelease /> inside <Suspense> once committed.
  useEffect(() => {
    if (bootError) dismissSplash();
  }, [bootError]);

  if (bootError) {
    return (
      <ErrorScene
        kind="crash"
        detail={describeError(bootError)}
        action={
          <Button size="sm" onClick={start}>
            {t("Try again")}
          </Button>
        }
      >
        {t("SideKick couldn't start. Try again, and if it keeps happening, the details below help.")}
      </ErrorScene>
    );
  }

  return (
    <QueryClientProvider client={queryClient} key={language}>
      <Suspense fallback={null}>
        {!ready ? null : (
          <>
            {phase === "setup" ? (
              <SetupScreen />
            ) : SIDECHAT ? (
              <SideChatWindow />
            ) : PIP ? (
              <PipWindow slug={PIP} />
            ) : CLIP ? (
              <ClipWindow id={CLIP} />
            ) : POPOUT_CHAT ? (
              <ChatPopoutWindow slug={POPOUT_CHAT} />
            ) : (
              <Shell />
            )}
            <SplashRelease />
          </>
        )}
      </Suspense>
      <TooltipLayer />
      <MoveToast />
    </QueryClientProvider>
  );
}

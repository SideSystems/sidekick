import { create } from "zustand";
import { z } from "zod";
import { openExternal } from "@/lib/open";
import { call } from "@/lib/ipc";
import { rememberPlace } from "./resumeAfterUpdate";
import { readPersisted, writePersisted } from "@/lib/persist";
import { describeError, toKickError } from "@/kick/errors";
import { useSettings } from "@/features/settings/settings";
import { usePlayerDock } from "@/features/player/miniPlayer";
import { usePip } from "@/features/multistream/pip";
import { pushNotification } from "@/features/notifications/notifications";
import { t } from "@/i18n";
import { shouldAutoInstall } from "./autoInstall";

export interface UpdateInfo {
  version: string;
  notes: string;
  /** Whether this build installs the update itself; a build that is not an AppImage downloads it from `downloadPage`. */
  installable: boolean;
  /** The GitHub release page of this version. */
  downloadPage: string;
  /** A made-up update for trying out the design; installing it does nothing. */
  preview?: boolean;
}

export type Phase = "idle" | "checking" | "available" | "installing" | "error";

interface UpdateState {
  phase: Phase;
  info: UpdateInfo | null;
  error: string | null;
  /** The last check finished and found nothing newer. */
  upToDate: boolean;
  /** This is a development build, which does not look for updates. */
  disabled: boolean;
}

export const useUpdates = create<UpdateState>(() => ({ phase: "idle", info: null, error: null, upToDate: false, disabled: false }));

/** Updates and their notes come from GitHub, so a failed request is not Kick's fault. */
export function describeGitHubError(error: unknown): string {
  return ["network", "http", "rate_limited", "invalid_response"].includes(toKickError(error).kind)
    ? t("GitHub is not answering right now. Try again later.")
    : describeError(error);
}

const CHECK_INTERVAL_MS = 10 * 60 * 1000;
/** Quiet period after a stream stops before an automatic update restarts the app. */
const IDLE_BEFORE_INSTALL_MS = 15_000;

/** The version the user was last told about, so a check every few minutes does not repeat the alert. */
let announcedVersion: string | null = null;

function announce(version: string, test = false, installable = true): void {
  const auto = useSettings.getState().updateMode === "auto";
  pushNotification(
    {
      kind: "update",
      title: t("SideKick {version} is available", { version: version }),
      body: test
        ? t("This is what an update notification looks like.")
        : !installable
          ? t("Use Download in the top bar to get it from the release page.")
          : auto
            ? t("It installs by itself once you are not watching a stream.")
            : t("Use Update in the top bar to install it."),
      href: null,
      imageUrl: null,
      thumbnailUrl: null,
    },
    { native: test ? "always" : "background" },
  );
}

/** Pretends a new version exists: the top bar button, the settings card and the alert, to see how they look. */
export function previewUpdate(): void {
  useUpdates.setState({
    phase: "available",
    info: {
      version: "9.9.9",
      notes: "A preview of the release notes.\nNothing is installed.",
      installable: true,
      downloadPage: "https://github.com/SideSystems/sidekick/releases",
      preview: true,
    },
    error: null,
    upToDate: false,
  });
  announce("9.9.9", true);
}

/** Asks GitHub whether a newer version exists. Never throws; the outcome is in the store. */
export async function checkForUpdates(): Promise<void> {
  const { phase } = useUpdates.getState();
  if (phase === "checking" || phase === "installing") return;
  useUpdates.setState({ phase: "checking", error: null });
  try {
    const { info, disabled } = await call<{ info: UpdateInfo | null; disabled: boolean }>("update_check");
    useUpdates.setState({ phase: info ? "available" : "idle", info, upToDate: !info && !disabled, disabled });
    if (info && info.version !== announcedVersion) {
      announcedVersion = info.version;
      announce(info.version, false, info.installable);
    }
  } catch (error) {
    useUpdates.setState({ phase: "error", error: describeGitHubError(error) });
  }
}

/**
 * Downloads, verifies and starts the installer. On success the app exits and comes back updated. A build that cannot install
 * itself (not an AppImage) opens the release page instead.
 */
export async function installUpdate(): Promise<void> {
  const { phase, info } = useUpdates.getState();
  if (phase !== "available" && phase !== "error") return;
  if (info && !info.installable) {
    await openExternal(info.downloadPage).catch((error: unknown) =>
      useUpdates.setState({ phase: "error", error: describeGitHubError(error) }),
    );
    return;
  }
  if (info?.preview) {
    // Preview: act out the installing state, then go back to normal.
    useUpdates.setState({ phase: "installing" });
    setTimeout(() => useUpdates.setState({ phase: "idle", info: null, upToDate: true }), 2500);
    return;
  }
  useUpdates.setState({ phase: "installing", error: null });
  try {
    // The app exits into the installer: note where the viewer is, so it opens there again.
    await rememberPlace();
    await call("update_install");
  } catch (error) {
    useUpdates.setState({ phase: "error", error: describeGitHubError(error) });
  }
}

/**
 * Something is being watched, so an automatic update must not restart the app: a stream, a multistream, a recording, a PiP window,
 * or an open SideChat (the main window may be hidden then, only the notification tells about the update).
 */
async function isWatching(): Promise<boolean> {
  if (usePlayerDock.getState().slug !== null || usePip.getState().slugs.length > 0) return true;
  const route = window.location.hash.replace(/^#/, "");
  if (route.startsWith("/multi") || /\/videos\/[^/]+/.test(route)) return true;
  // If asking fails, count it as watching: a missed install waits for the next check, a wrong one closes the chat.
  return call<boolean>("sidechat_is_open").catch(() => true);
}

/**
 * Runs for the lifetime of the app: checks at start and every 10 minutes (unless updates are off) and, in
 * automatic mode, installs only while no stream is open, a little after the last one closed.
 */
export function startUpdateWatcher(): () => void {
  let installTimer: ReturnType<typeof setTimeout> | undefined;

  const scheduleInstall = async () => {
    clearTimeout(installTimer);
    const { phase, info } = useUpdates.getState();
    // Not while somebody is watching: the next change of the player, the route or the check schedules it again.
    const watching = await isWatching();
    // Another call may have set a timer while this one waited.
    clearTimeout(installTimer);
    if (!shouldAutoInstall({ phase, info, mode: useSettings.getState().updateMode, watching })) return;
    installTimer = setTimeout(async () => {
      if (!(await isWatching()) && useSettings.getState().updateMode === "auto") void installUpdate();
    }, IDLE_BEFORE_INSTALL_MS);
  };

  const check = async () => {
    if (useSettings.getState().updateMode === "off") return;
    await checkForUpdates();
    await scheduleInstall();
  };

  void check();
  const interval = setInterval(() => void check(), CHECK_INTERVAL_MS);
  const reschedule = () => void scheduleInstall();
  const unsubscribeDock = usePlayerDock.subscribe(reschedule);
  const unsubscribePip = usePip.subscribe(reschedule);
  window.addEventListener("hashchange", reschedule);
  const unsubscribeSettings = useSettings.subscribe((state, previous) => {
    if (state.updateMode === previous.updateMode) return;
    if (state.updateMode === "off") clearTimeout(installTimer);
    else if (previous.updateMode === "off") void check();
    else reschedule();
  });

  return () => {
    clearTimeout(installTimer);
    clearInterval(interval);
    unsubscribeDock();
    unsubscribePip();
    window.removeEventListener("hashchange", reschedule);
    unsubscribeSettings();
  };
}

const ReleaseNoteSchema = z.object({ version: z.string(), date: z.string().nullable(), notes: z.string() });
export type ReleaseNote = z.infer<typeof ReleaseNoteSchema>;

const HISTORY_KEY = "version-history";

interface HistoryState {
  items: ReleaseNote[] | null;
  loading: boolean;
  error: string | null;
}

export const useVersionHistory = create<HistoryState>(() => ({ items: null, loading: false, error: null }));

/** The published versions and their release notes (GitHub releases). When GitHub refuses, those from the last time. */
export async function loadVersionHistory(): Promise<void> {
  if (useVersionHistory.getState().loading) return;
  useVersionHistory.setState({ loading: true, error: null });
  try {
    const items = await call<ReleaseNote[]>("update_history");
    useVersionHistory.setState({ items, loading: false });
    void writePersisted(HISTORY_KEY, items).catch(() => undefined);
  } catch (error) {
    const items =
      useVersionHistory.getState().items ?? (await readPersisted(HISTORY_KEY, z.array(ReleaseNoteSchema)).catch(() => undefined));
    useVersionHistory.setState(items ? { items, loading: false } : { loading: false, error: describeGitHubError(error) });
  }
}

/** Installs SideKick Nightly next to this app: on Windows the backend opens its installer, elsewhere its download page opens. */
export async function installNightly(): Promise<void> {
  const page = await call<string | null>("nightly_install");
  if (page) await openExternal(page);
}

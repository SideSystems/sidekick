import { z } from "zod";
import { create } from "zustand";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { readPersisted, writePersisted } from "@/lib/persist";
import { useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { notificationSoundName } from "@/lib/platform";

/**
 * The app's notification centre: go-live alerts, a ready daily reward, …
 * Each one lands in the bell's list (kept across restarts) and shows as an
 * in-app toast. When the window isn't in front, the OS gets a native
 * notification instead, since an in-app toast would go unseen.
 */
const NotificationSchema = z.object({
  id: z.string(),
  kind: z.enum(["live", "reward", "test", "update"]),
  title: z.string(),
  body: z.string(),
  /** In-app route opened by a click, e.g. /c/rivercat. */
  href: z.string().nullable(),
  imageUrl: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  at: z.number(),
  read: z.boolean(),
});

export type AppNotification = z.infer<typeof NotificationSchema>;

const STORAGE_KEY = "notifications";
const MAX_KEPT = 50;
const TOAST_MS = 8_000;

interface NotificationState {
  items: AppNotification[];
  /** Ids currently shown as toasts, newest last. */
  toasts: string[];
}

export const useNotifications = create<NotificationState>(() => ({ items: [], toasts: [] }));

function save(): void {
  void writePersisted(STORAGE_KEY, useNotifications.getState().items).catch(() => undefined);
}

export async function loadNotifications(): Promise<void> {
  const stored = await readPersisted(STORAGE_KEY, z.array(NotificationSchema)).catch(() => undefined);
  if (stored) useNotifications.setState({ items: stored.slice(0, MAX_KEPT) });
}

async function nativePermission(): Promise<boolean> {
  if (await isPermissionGranted()) return true;
  return (await requestPermission()) === "granted";
}

export function dismissToast(id: string): void {
  useNotifications.setState((s) => ({ toasts: s.toasts.filter((t) => t !== id) }));
}

/** Adds a notification. `native`: "background" sends a native notification only while the app isn't in front. */
export function pushNotification(
  input: Omit<AppNotification, "id" | "at" | "read">,
  { native = "background" }: { native?: "background" | "always" | "never" } = {},
): void {
  const item: AppNotification = { ...input, id: crypto.randomUUID(), at: Date.now(), read: false };
  const inFront = !document.hidden && document.hasFocus();
  useNotifications.setState((s) => ({
    items: [item, ...s.items].slice(0, MAX_KEPT),
    toasts: inFront || native === "always" ? [...s.toasts, item.id].slice(-3) : s.toasts,
  }));
  save();
  setTimeout(() => dismissToast(item.id), TOAST_MS);
  if (native === "always" || (native === "background" && !inFront)) {
    // Without a sound name the notification is shown silently.
    const sound = notificationSoundName(useSettings.getState().notificationSound);
    void nativePermission().then((granted) => granted && sendNotification({ title: item.title, body: item.body, ...(sound && { sound }) }));
  }
}

export function markRead(id: string): void {
  useNotifications.setState((s) => ({ items: s.items.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
  save();
}

export function markAllRead(): void {
  useNotifications.setState((s) => ({ items: s.items.map((n) => (n.read ? n : { ...n, read: true })) }));
  save();
}

export function clearNotifications(): void {
  useNotifications.setState({ items: [], toasts: [] });
  save();
}

/** Shows what a go-live alert looks like (Settings → General, and for checking the design). */
export function sendTestNotification(stream?: {
  slug: string;
  username: string;
  title: string;
  avatarUrl: string | null;
  thumbnailUrl: string | null;
}): void {
  pushNotification(
    {
      kind: "test",
      title: t("{v1} is live", { v1: stream?.username ?? "SideKick" }),
      body: stream?.title ?? t("This is what a go-live notification looks like."),
      href: stream ? `/c/${stream.slug}` : null,
      imageUrl: stream?.avatarUrl ?? null,
      thumbnailUrl: stream?.thumbnailUrl ?? null,
    },
    { native: "always" },
  );
}

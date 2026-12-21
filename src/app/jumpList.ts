import { t } from "@/i18n";
import { call } from "@/lib/ipc";
import { useFavorites } from "@/features/library/favorites";
import { followKeyOf, useLibrary } from "@/features/library/library";
import { useSettings } from "@/features/settings/settings";

/**
 * The taskbar button's right-click menu on Windows: the favorites, the last channels watched and "Open SideChat". Rebuilt (a moment
 * after the last change) whenever one of them or the language changes, each channel with its avatar; the native side does nothing
 * elsewhere.
 */

const RECENT_COUNT = 5;
const SETTLE_MS = 1_500;
/** The icon's side in pixels: Windows shrinks it to the menu's 16 to 32, sharp on high-DPI screens too. */
const ICON_PX = 64;

/** Each avatar drawn once a session: its link to a round PNG (base64), or null when it could not be fetched or drawn. */
const icons = new Map<string, Promise<string | null>>();

async function drawIcon(url: string): Promise<string | null> {
  try {
    const bytes = await call<ArrayBuffer>("jump_list_avatar", { url });
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const canvas = new OffscreenCanvas(ICON_PX, ICON_PX);
    const g = canvas.getContext("2d")!;
    g.beginPath();
    g.arc(ICON_PX / 2, ICON_PX / 2, ICON_PX / 2, 0, Math.PI * 2);
    g.clip();
    g.drawImage(bitmap, 0, 0, ICON_PX, ICON_PX);
    bitmap.close();
    const png = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
    let binary = "";
    for (const byte of png) binary += String.fromCharCode(byte);
    return btoa(binary);
  } catch {
    return null;
  }
}

function iconFor(url: string | null): Promise<string | null> {
  if (!url) return Promise.resolve(null);
  let icon = icons.get(url);
  if (!icon) icons.set(url, (icon = drawIcon(url)));
  return icon;
}

async function build() {
  const { follows, recents } = useLibrary.getState();
  const known = new Map<string, { name: string; avatarUrl: string | null }>();
  for (const c of [...recents, ...follows]) known.set(followKeyOf(c), c);
  const channel = async (key: string, c?: { name: string; avatarUrl: string | null }) => ({
    key,
    name: c?.name ?? key,
    icon: await iconFor(c?.avatarUrl ?? null),
  });
  return {
    favoritesTitle: t("Favorites"),
    recentTitle: t("Recently watched"),
    sidechatTitle: t("Open SideChat"),
    favorites: await Promise.all(useFavorites.getState().slugs.map((key) => channel(key, known.get(key)))),
    recent: await Promise.all(recents.slice(0, RECENT_COUNT).map((c) => channel(followKeyOf(c), c))),
  };
}

/** For the main window, once the library is loaded; returns the stop. */
export function startJumpList(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = "";
  const sync = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const list = await build();
      const json = JSON.stringify(list);
      if (json === last) return;
      last = json;
      void call("jump_list_set", { list }).catch(() => undefined);
    }, SETTLE_MS);
  };
  const stops = [useFavorites.subscribe(sync), useLibrary.subscribe(sync), useSettings.subscribe(sync)];
  sync();
  return () => {
    clearTimeout(timer);
    for (const stop of stops) stop();
  };
}

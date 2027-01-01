import { call } from "@/lib/ipc";

/** What a link to YouTube, TikTok, Spotify, SoundCloud or a Discord invite is called, as the site tells it. */
export interface LinkPreview {
  title: string;
  /** The channel or artist; a Discord server's online count. */
  by: string | null;
  /** SoundCloud only: its picture, and the address of SoundCloud's player for it. */
  artwork?: string | null;
  player?: string | null;
}

/** Asked of the native layer: these sites cannot be called from the webview. Null when the site has nothing to say. */
export function getLinkPreview(link: string): Promise<LinkPreview | null> {
  return call<LinkPreview | null>("link_preview", { link });
}

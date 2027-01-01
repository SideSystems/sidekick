import { create } from "zustand";
import { useSettings } from "@/features/settings/settings";

const WIDGET_ORIGIN = "https://w.soundcloud.com";

export interface Song {
  /** The link in chat. */
  url: string;
  title: string;
  by: string | null;
  artwork: string | null;
  /** The address of SoundCloud's own player for it. */
  player: string;
}

/** A track of the playlist. The player learns the names of a long one bit by bit. */
export interface QueuedSong {
  title: string | null;
  by: string | null;
  artwork: string | null;
  /** ms */
  duration: number | null;
}

interface SongPlayer {
  song: Song | null;
  playing: boolean;
  failed: boolean;
  /** ms */
  position: number;
  duration: number;
  /** The playlist's tracks (one for a single track), and which of them is on. */
  queue: QueuedSong[];
  index: number;
  /** Its own, started from the app's; null until a song is first played. */
  sound: { volume: number; muted: boolean } | null;
}

const IDLE = { playing: false, failed: false, position: 0, duration: 0, queue: [] as QueuedSong[], index: 0 };

/** How many times the player is asked again for names it did not have yet, a second apart. */
const QUEUE_RETRIES = 15;

/** The bar's song, one per window. Kept apart from the messages: a busy chat drops old ones, which would cut the song off. */
export const useSongPlayer = create<SongPlayer>(() => ({ song: null, sound: null, ...IDLE }));

/** How much of the window's bottom the bar takes (px). */
export const SONG_BAR_HEIGHT = 64;

let widget: Window | null = null;
let queueRetries = 0;
let queueTimer: ReturnType<typeof setTimeout> | undefined;

/** What SoundCloud's api.js sends; the app's CSP lets no foreign script in. */
function send(method: string, value?: unknown): void {
  widget?.postMessage(JSON.stringify({ method, value }), WIDGET_ORIGIN);
}

/** Plays the song, or pauses and resumes it when it is the one in the bar. */
export function playSong(song: Song): void {
  const { song: current, sound } = useSongPlayer.getState();
  if (current?.url === song.url) return toggleSong();
  const { volume, muted } = useSettings.getState();
  useSongPlayer.setState({ song, sound: sound ?? { volume, muted }, ...IDLE });
}

export const closeSong = () => useSongPlayer.setState({ song: null, ...IDLE });
export const toggleSong = () => send("toggle");
export const skipSong = (direction: 1 | -1) => send(direction === 1 ? "next" : "prev");

/** Plays the queue's track at `index`. */
export function playQueued(index: number): void {
  send("skip", index);
  send("play");
}

export function seekSong(position: number): void {
  useSongPlayer.setState({ position });
  send("seekTo", position);
}

export function setSongSound(volume: number, muted: boolean): void {
  useSongPlayer.setState({ sound: { volume, muted } });
  send("setVolume", muted ? 0 : Math.round(volume * 100));
}

interface WidgetSound {
  title?: string;
  duration?: number;
  artwork_url?: string | null;
  user?: { username?: string };
}

function readQueue(sounds: WidgetSound[]): void {
  useSongPlayer.setState({
    queue: sounds.map((s) => ({
      title: s.title ?? null,
      by: s.user?.username ?? null,
      artwork: s.artwork_url ?? null,
      duration: s.duration ?? null,
    })),
  });
  clearTimeout(queueTimer);
  if (queueRetries > 0 && sounds.some((s) => !s.title)) {
    queueRetries--;
    queueTimer = setTimeout(() => send("getSounds"), 1000);
  }
}

/** What the player tells of itself. */
export function onWidgetMessage(raw: string): void {
  let message: { method?: string; value?: unknown };
  try {
    message = JSON.parse(raw) as typeof message;
  } catch {
    return;
  }
  const { method, value } = message;
  const { song, sound } = useSongPlayer.getState();
  if (!song) return;
  switch (method) {
    case "ready":
      for (const event of ["play", "pause", "finish", "playProgress", "error"]) send("addEventListener", event);
      // Only now: started by itself, it would play at full volume.
      if (sound) setSongSound(sound.volume, sound.muted);
      send("play");
      send("getSounds");
      break;
    case "play":
      useSongPlayer.setState({ playing: true, failed: false });
      // A playlist goes on to another track.
      send("getDuration");
      send("getCurrentSound");
      send("getCurrentSoundIndex");
      break;
    case "pause":
    case "finish":
      useSongPlayer.setState({ playing: false });
      break;
    case "error":
      useSongPlayer.setState({ playing: false, failed: true });
      break;
    case "playProgress": {
      const position = (value as { currentPosition?: unknown } | null)?.currentPosition;
      if (typeof position === "number") useSongPlayer.setState({ position });
      break;
    }
    case "getDuration":
      if (typeof value === "number") useSongPlayer.setState({ duration: value });
      break;
    case "getSounds":
      if (Array.isArray(value)) readQueue(value as WidgetSound[]);
      break;
    case "getCurrentSoundIndex":
      if (typeof value === "number") useSongPlayer.setState({ index: value });
      break;
    case "getCurrentSound": {
      const current = value as WidgetSound | null;
      if (current?.title) {
        useSongPlayer.setState({
          song: {
            ...song,
            title: current.title,
            by: current.user?.username ?? song.by,
            artwork: current.artwork_url ?? song.artwork,
          },
        });
      }
      break;
    }
  }
}

/** Listens to the player in `frame` for as long as it is there. */
export function followWidget(frame: HTMLIFrameElement): () => void {
  widget = frame.contentWindow;
  queueRetries = QUEUE_RETRIES;
  const onMessage = (event: MessageEvent) => {
    if (event.origin === WIDGET_ORIGIN && event.source === frame.contentWindow && typeof event.data === "string")
      onWidgetMessage(event.data);
  };
  window.addEventListener("message", onMessage);
  return () => {
    window.removeEventListener("message", onMessage);
    clearTimeout(queueTimer);
    widget = null;
  };
}

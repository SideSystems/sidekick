import { emit, listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { windowLabel } from "@/app/openInApp";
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
  /** What the link was called; a playlist's `song` changes with its track. */
  name: string;
  /** Asked to play, not heard yet. */
  loading: boolean;
  playing: boolean;
  failed: boolean;
  /** ms */
  position: number;
  duration: number;
  /** The playlist's tracks (one for a single track), and which of them is on. */
  queue: QueuedSong[];
  index: number;
  /** The playlist again after its last track, or the same track again. Stays for the next song too. */
  repeat: "off" | "all" | "one";
  /** Its own, started from the app's; null until a song is first played. */
  sound: { volume: number; muted: boolean } | null;
  /** The bar's height in this window (px). */
  barHeight: number;
  /** The other windows (chats) a song plays in now. */
  elsewhere: string[];
}

const IDLE = { loading: false, playing: false, failed: false, position: 0, duration: 0, queue: [] as QueuedSong[], index: 0 };

/** How many times the player is asked again for names it did not have yet, a second apart. */
const QUEUE_RETRIES = 15;

/** The bar's song, one per window. Kept apart from the messages: a busy chat drops old ones, which would cut the song off. */
export const useSongPlayer = create<SongPlayer>(() => ({
  song: null,
  name: "",
  repeat: "off",
  sound: null,
  barHeight: 0,
  elsewhere: [],
  ...IDLE,
}));

/** For this long after a seek (ms) the player may still tell the old position. */
const SEEK_SETTLE = 400;

let widget: Window | null = null;
let seekedAt = 0;
let queueRetries = 0;
let queueTimer: ReturnType<typeof setTimeout> | undefined;

/** What SoundCloud's api.js sends; the app's CSP lets no foreign script in. */
function send(method: string, value?: unknown): void {
  widget?.postMessage(JSON.stringify({ method, value }), WIDGET_ORIGIN);
}

/** Plays the song, or pauses and resumes it when it is the one in the bar. */
export function playSong(song: Song): void {
  const { song: current, sound } = useSongPlayer.getState();
  // The same song can be linked in several ways.
  if (current?.player === song.player) return toggleSong();
  const { volume, muted } = useSettings.getState();
  useSongPlayer.setState({ song, name: song.title, sound: sound ?? { volume, muted }, ...IDLE, loading: true });
}

export const closeSong = () => useSongPlayer.setState({ song: null, ...IDLE });
export const toggleSong = () => send("toggle");

export function skipSong(direction: 1 | -1): void {
  const { repeat, index, queue } = useSongPlayer.getState();
  if (direction === 1 && repeat === "all" && index === queue.length - 1) playQueued(0);
  else send(direction === 1 ? "next" : "prev");
}

/** Off, the playlist, this track; for a single track only off and on. */
export function cycleRepeat(): void {
  const { repeat, queue } = useSongPlayer.getState();
  const list = queue.length > 1;
  useSongPlayer.setState({ repeat: repeat === "off" ? (list ? "all" : "one") : repeat === "all" && list ? "one" : "off" });
}

/** A track ended. The player goes on to a playlist's next one by itself. */
function onFinish(): void {
  const { repeat, index, queue } = useSongPlayer.getState();
  const last = index >= queue.length - 1;
  useSongPlayer.setState({ playing: false, loading: repeat !== "off" || !last });
  if (repeat === "one" || (repeat === "all" && queue.length <= 1)) {
    if (queue.length > 1) send("skip", index);
    seekSong(0);
    send("play");
  } else if (repeat === "all" && last) playQueued(0);
}

/** Plays the queue's track at `index`. */
export function playQueued(index: number): void {
  useSongPlayer.setState({ loading: true, failed: false });
  send("skip", index);
  send("play");
}

export function seekSong(position: number): void {
  seekedAt = Date.now();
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
      useSongPlayer.setState({ loading: false, playing: true, failed: false });
      // A playlist goes on to another track.
      send("getDuration");
      send("getCurrentSound");
      send("getCurrentSoundIndex");
      break;
    case "pause":
      useSongPlayer.setState({ playing: false });
      break;
    case "finish":
      onFinish();
      break;
    case "error":
      useSongPlayer.setState({ loading: false, playing: false, failed: true });
      break;
    case "playProgress": {
      const position = (value as { currentPosition?: unknown } | null)?.currentPosition;
      if (typeof position === "number" && Date.now() - seekedAt > SEEK_SETTLE) useSongPlayer.setState({ position });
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

/** Also sent by the native side when a chat window closes. */
const PLAYING_EVENT = "song://playing";
/** The main window, opened while a chat window may already play a song, asks for it. */
const ASK_EVENT = "song://ask";

interface PlayingElsewhere {
  window: string;
  playing: boolean;
}

/** Tells the other windows whether a song plays in this one: the main window mutes its stream for it. */
export function tellPlaying(playing: boolean): void {
  void emit(PLAYING_EVENT, { window: windowLabel(), playing } satisfies PlayingElsewhere).catch(() => undefined);
}

export function onPlayingElsewhere({ window, playing }: PlayingElsewhere): void {
  if (window === windowLabel()) return;
  const others = useSongPlayer.getState().elsewhere.filter((label) => label !== window);
  useSongPlayer.setState({ elsewhere: playing ? [...others, window] : others });
}

export function watchPlayingElsewhere(): () => void {
  const unlisten = listen<PlayingElsewhere>(PLAYING_EVENT, (event) => onPlayingElsewhere(event.payload));
  // Asked only once the answers are listened for.
  void unlisten.then(() => emit(ASK_EVENT)).catch(() => undefined);
  return () => void unlisten.then((stop) => stop()).catch(() => undefined);
}

/** Answers a window that asks whether a song plays in this one. */
export function answerPlaying(): () => void {
  const unlisten = listen(ASK_EVENT, () => tellPlaying(useSongPlayer.getState().playing));
  unlisten.catch(() => undefined);
  return () => void unlisten.then((stop) => stop()).catch(() => undefined);
}

import { beforeEach, expect, it, vi } from "vitest";
import {
  cycleRepeat,
  followWidget,
  onPlayingElsewhere,
  onWidgetMessage,
  playQueued,
  playSong,
  seekSong,
  setSongSound,
  skipSong,
  useSongPlayer,
  type Song,
} from "./songPlayer";

const song: Song = {
  url: "https://soundcloud.com/a/b",
  title: "B",
  by: "A",
  artwork: null,
  player: "https://w.soundcloud.com/player/?url=x",
};
const posted = vi.fn();
const says = (method: string, value?: unknown) => onWidgetMessage(JSON.stringify({ method, value }));
const sent = () => posted.mock.calls.map(([text]) => JSON.parse(text as string) as { method: string; value?: unknown });

beforeEach(() => {
  vi.stubGlobal("window", { addEventListener: () => undefined, removeEventListener: () => undefined });
  posted.mockReset();
  useSongPlayer.setState({ song: null, repeat: "off", sound: { volume: 0.3, muted: false } });
  playSong(song);
  followWidget({ contentWindow: { postMessage: posted } } as unknown as HTMLIFrameElement);
});

it("sets the volume before it starts to play", () => {
  says("ready");
  const methods = sent().map((m) => m.method);
  expect(sent()).toContainEqual({ method: "setVolume", value: 30 });
  expect(methods.indexOf("setVolume")).toBeLessThan(methods.indexOf("play"));
  setSongSound(0.3, true);
  expect(sent().at(-1)).toEqual({ method: "setVolume", value: 0 });
});

it("follows the player, and a playlist to its next track", () => {
  says("play");
  says("getDuration", 213000);
  says("playProgress", { currentPosition: 4200 });
  says("getCurrentSound", { title: "Next", user: { username: "C" }, artwork_url: null });
  expect(useSongPlayer.getState()).toMatchObject({
    playing: true,
    duration: 213000,
    position: 4200,
    song: { url: song.url, title: "Next", by: "C" },
  });
  says("finish");
  expect(useSongPlayer.getState().playing).toBe(false);
});

it("lists a playlist, asks again for the names still missing and plays the track picked", () => {
  vi.useFakeTimers();
  says("getSounds", [{ title: "One", duration: 1000, user: { username: "C" }, artwork_url: "https://i1.sndcdn.com/a.jpg" }, { id: 2 }]);
  says("getCurrentSoundIndex", 1);
  expect(useSongPlayer.getState()).toMatchObject({
    index: 1,
    queue: [
      { title: "One", by: "C", duration: 1000, artwork: "https://i1.sndcdn.com/a.jpg" },
      { title: null, duration: null },
    ],
  });
  vi.advanceTimersByTime(1000);
  expect(sent().map((m) => m.method)).toEqual(["getSounds"]);
  says("getSounds", [{ title: "One" }, { title: "Two" }]);
  vi.advanceTimersByTime(5000);
  expect(sent()).toHaveLength(1);
  vi.useRealTimers();
  playQueued(1);
  expect(sent().slice(-2)).toEqual([{ method: "skip", value: 1 }, { method: "play" }]);
});

it("pauses the song in the bar instead of starting it again", () => {
  says("playProgress", { currentPosition: 4200 });
  playSong(song);
  expect(sent().at(-1)).toEqual({ method: "toggle" });
  expect(useSongPlayer.getState().position).toBe(4200);
});

it("shows it is loading until the song is heard, and keeps the place sought", () => {
  vi.useFakeTimers({ now: Date.now() + 10_000 });
  expect(useSongPlayer.getState().loading).toBe(true);
  says("play");
  expect(useSongPlayer.getState().loading).toBe(false);
  seekSong(90_000);
  says("playProgress", { currentPosition: 4200 });
  expect(useSongPlayer.getState().position).toBe(90_000);
  vi.advanceTimersByTime(1000);
  says("playProgress", { currentPosition: 91_000 });
  expect(useSongPlayer.getState().position).toBe(91_000);
  vi.useRealTimers();
});

it("repeats a single track, and only when asked to", () => {
  says("getSounds", [{ title: "B" }]);
  says("finish");
  expect(sent()).toEqual([]);
  expect(useSongPlayer.getState().loading).toBe(false);
  cycleRepeat();
  says("finish");
  expect(sent()).toEqual([{ method: "seekTo", value: 0 }, { method: "play" }]);
  cycleRepeat();
  expect(useSongPlayer.getState().repeat).toBe("off");
});

it("repeats a playlist after its last track, or one track of it", () => {
  says("getSounds", [{ title: "One" }, { title: "Two" }]);
  cycleRepeat();
  says("finish");
  expect(sent()).toEqual([]);
  says("getCurrentSoundIndex", 1);
  says("finish");
  expect(sent()).toEqual([{ method: "skip", value: 0 }, { method: "play" }]);
  posted.mockReset();
  skipSong(1);
  expect(sent()).toEqual([{ method: "skip", value: 0 }, { method: "play" }]);
  posted.mockReset();
  cycleRepeat();
  says("finish");
  expect(sent()).toEqual([{ method: "skip", value: 1 }, { method: "seekTo", value: 0 }, { method: "play" }]);
});

it("resumes the same song from another link to it", () => {
  playSong({ ...song, url: `${song.url}?utm_source=clipboard` });
  expect(sent()).toEqual([{ method: "toggle" }]);
});

it("knows which other windows play a song", () => {
  onPlayingElsewhere({ window: "sidechat", playing: true });
  onPlayingElsewhere({ window: "sidechat", playing: true });
  onPlayingElsewhere({ window: "chat-popout", playing: true });
  expect(useSongPlayer.getState().elsewhere).toEqual(["sidechat", "chat-popout"]);
  onPlayingElsewhere({ window: "sidechat", playing: false });
  expect(useSongPlayer.getState().elsewhere).toEqual(["chat-popout"]);
});

it("survives what is not a message of the player", () => {
  onWidgetMessage("not json");
  says("somethingElse");
  expect(useSongPlayer.getState().song).toEqual(song);
});

import { create } from "zustand";
import type { NowPlaying } from "@/kick/thirdParty/lanyard";
import { t } from "@/i18n";

/** A made-up song for trying out where the pill goes: on while set, in whatever player is open. Not saved. */
export const useDemo = create<{ song: NowPlaying | null }>(() => ({ song: null }));

export function useNowPlayingDemo(): boolean {
  return useDemo((s) => s.song !== null);
}

export function setNowPlayingDemo(on: boolean): void {
  const now = Date.now();
  useDemo.setState({
    song: on
      ? {
          track: t("Hey Jude"),
          artist: t("The Beatles"),
          album: "1",
          artUrl: null,
          url: "https://open.spotify.com/search/Hey%20Jude%20The%20Beatles",
          startsAt: now - 45_000,
          endsAt: now + 135_000,
        }
      : null,
  });
}

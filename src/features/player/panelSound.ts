import { create } from "zustand";

/**
 * The sound of the panels (features/tabs), for this run only. The players of the panels behind play on, so with more than one panel
 * each channel is muted by itself, as a browser's tabs are (setChannelSound in the settings decides which). All are channel keys.
 */
export const usePanelSound = create<{
  /** How many panels there are. */
  panels: number;
  muted: string[];
  /** Channels whose live player runs right now, heard or not. */
  playing: string[];
}>(() => ({ panels: 1, muted: [], playing: [] }));

export function setPlaying(slug: string, playing: boolean): void {
  const rest = usePanelSound.getState().playing.filter((k) => k !== slug);
  usePanelSound.setState({ playing: playing ? [...rest, slug] : rest });
}

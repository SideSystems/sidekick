/** The sound of the supporters' announcement: one track, mixed to the times in {@link file://./supporterShow.ts}. */
import { createSoundPlayer } from "@/features/supporters/soundPlayer";

export interface ShowSound {
  /** Goes on from this moment of the show, in ms. */
  jump(at: number): void;
  applyVolume(): void;
  dispose(): void;
}

/** Starts with the show. Where sound may only follow a click, it joins the show at that click. */
export function playShowSound(): ShowSound | null {
  const player = createSoundPlayer();
  if (!player) return null;
  const { context } = player;
  let start = performance.now();
  let track: AudioBuffer | undefined;
  let playing = false;
  let gone = false;
  const play = () => {
    const offset = (performance.now() - start) / 1000;
    if (gone || !track || context.state !== "running" || offset >= track.duration) return;
    playing = true;
    player.start(track, { in: 0, offset });
  };
  const join = () => {
    if (!playing) play();
  };
  void context.resume().then(join);
  void player
    .load("/sounds/supporters.mp3")
    .then((loaded) => {
      track = loaded;
      join();
    })
    .catch(() => undefined);
  return {
    jump(at) {
      start = performance.now() - at;
      void context.resume().then(play);
    },
    applyVolume: player.applyVolume,
    dispose() {
      gone = true;
      player.dispose();
    },
  };
}

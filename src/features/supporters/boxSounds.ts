/** The sound of a daily box: one finished track per rarity, mixed to the times in {@link file://./boxShow.ts}. */
import { SHOW } from "./boxShow";
import type { Rarity } from "./looks";
import { createSoundPlayer } from "./soundPlayer";

const RARITIES: readonly Rarity[] = ["common", "rare", "epic", "legendary"];
/** The tracks begin this long before the moment the piece is known. */
export const LEAD_MS = 850;

/** When to start a track, in seconds from now, and where in it. `gone`: milliseconds since the piece was known; negative before it. */
export function trackAt(gone: number): { in: number; offset: number } {
  const at = (LEAD_MS + gone) / 1000;
  return { in: Math.max(0, -at), offset: Math.max(0, at) };
}

export interface BoxSounds {
  /** The click: the beginning that all tracks share, until the server has answered. */
  begin(): void;
  /** Plays from the moment `gone`, instead of what plays now. */
  play(rarity: Rarity, gone: number): void;
  /** Nothing came: the box stays shut. */
  stop(): void;
  /** Reads the volume and the mute button again. */
  applyVolume(): void;
  dispose(): void;
}

/** Without a sound card, or without the files, the box opens silently. */
export function createBoxSounds(): BoxSounds | null {
  const player = createSoundPlayer();
  if (!player) return null;
  const { context } = player;
  const tracks = new Map<Rarity, AudioBuffer>();
  for (const rarity of RARITIES)
    void player
      .load(`/sounds/box/${rarity}.mp3`)
      .then((track) => tracks.set(rarity, track))
      .catch(() => undefined);
  return {
    begin() {
      const gain = player.start(tracks.get("common"), { in: 0, offset: 0 });
      // The first beat belongs to the piece.
      gain?.gain.setTargetAtTime(0, context.currentTime + (LEAD_MS + SHOW.beats[0]!) / 1000 - 0.4, 0.08);
    },
    play: (rarity, gone) => void player.start(tracks.get(rarity), trackAt(gone)),
    stop: () => player.fadeOut(0.4),
    applyVolume: player.applyVolume,
    dispose: player.dispose,
  };
}

import { NowPlaying } from "@/features/integrations/NowPlaying";
import { useSettings } from "@/features/settings/settings";

/** The streamer's song the way the viewer chose for Big Picture: a spinning record, or the quiet line of text. */
export function BigPictureSong({ slug, compact = false }: { slug: string; compact?: boolean }) {
  const style = useSettings((s) => s.bigPictureNowPlayingStyle);
  return (
    <NowPlaying slug={slug} variant={style === "disc" ? "vinyl" : "pill"} plain={style === "minimal"} always large compact={compact} />
  );
}

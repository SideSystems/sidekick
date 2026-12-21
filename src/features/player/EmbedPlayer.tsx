import { t } from "@/i18n";

/**
 * Fallback player (Settings → Player). Kick's embed is the player its Developer
 * Agreement prescribes, but it is capped at 720p with no quality control, so
 * the app defaults to NativePlayer.
 *
 * Sandbox: scripts + its own origin only. No popups, no top-level navigation,
 * no access to our IPC (capabilities are scoped to the app's own origin).
 */
export function EmbedPlayer({ slug, autoplay }: { slug: string; autoplay: boolean }) {
  const src = `https://player.kick.com/${encodeURIComponent(slug)}?autoplay=${autoplay}&muted=false`;
  return (
    <iframe
      key={slug}
      src={src}
      title={t("{slug} stream", { slug: slug })}
      className="size-full border-0 bg-black"
      allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
      allowFullScreen
      sandbox="allow-scripts allow-same-origin allow-presentation"
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}

import { useEffect, useSyncExternalStore, type ComponentType } from "react";
import { Globe } from "lucide-react";
import { KickMark } from "@/components/PlatformMark";
import { SOCIAL_NAMES, SocialIcon } from "@/components/SocialIcon";
import { cn } from "@/lib/cn";
import type { LinkPlatform } from "@/kick/knownLink";
import { pictureVar } from "./pictures";

type Icons = Readonly<Record<string, ComponentType<{ className?: string; "aria-hidden"?: boolean }>>>;

let icons: Icons | null = null;
const waiting = new Set<() => void>();

/** Loads the general icons, once; a failed load is tried again the next time somebody needs them. */
export async function loadIcons(): Promise<Icons> {
  if (!icons) {
    icons = (await import("./allIcons")).icons as Icons;
    for (const tell of waiting) tell();
  }
  return icons;
}

const subscribe = (tell: () => void) => {
  waiting.add(tell);
  return () => void waiting.delete(tell);
};
const loaded = () => icons;

/** An icon by its saved name: `brand:youtube`, `lucide:Gift` or the partner's `own:<file>` (useOwnPictures loads it). One this app does not know is a globe. */
export function BlockIcon({ name, className }: { name: string; className?: string }) {
  const all = useSyncExternalStore(subscribe, loaded, loaded);
  const [kind, id = ""] = name.split(":");
  const general = kind === "lucide";
  useEffect(() => {
    if (general) void loadIcons().catch(() => {});
  }, [general]);
  const size = cn("size-4 shrink-0", className);
  if (kind === "brand" && id === "kick") return <KickMark className={cn(size, "fill-current")} />;
  if (kind === "brand" && Object.hasOwn(SOCIAL_NAMES, id)) return <SocialIcon platform={id as LinkPlatform} className={size} />;
  if (kind === "own" && id.endsWith(".png"))
    return (
      <span aria-hidden className={cn(size, "inline-block")} style={{ background: `${pictureVar(name)} center / contain no-repeat` }} />
    );
  // Holds the place until the icons arrive.
  if (general && !all) return <span aria-hidden className={size} />;
  const Icon = (general && all && Object.hasOwn(all, id) && all[id]) || Globe;
  return <Icon className={size} aria-hidden />;
}

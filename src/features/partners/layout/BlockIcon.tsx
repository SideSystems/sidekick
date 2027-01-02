import { useEffect, useSyncExternalStore, type ComponentType } from "react";
import { Globe } from "lucide-react";
import { KickMark } from "@/components/PlatformMark";
import { SOCIAL_NAMES, SocialIcon } from "@/components/SocialIcon";
import { cn } from "@/lib/cn";
import type { LinkPlatform } from "@/kick/knownLink";
import { pictureVar } from "./pictures";

type Icons = Readonly<Record<string, ComponentType<{ className?: string; "aria-hidden"?: boolean }>>>;

export type Logos = Readonly<Record<string, { title: string; path: string }>>;

/** A big file of icons: loaded once, and a failed load is tried again the next time somebody needs it. */
function library<T>(read: () => Promise<T>) {
  let all: T | null = null;
  const waiting = new Set<() => void>();
  const load = async (): Promise<T> => {
    if (!all) {
      all = await read();
      for (const tell of waiting) tell();
    }
    return all;
  };
  const subscribe = (tell: () => void) => {
    waiting.add(tell);
    return () => void waiting.delete(tell);
  };
  const loaded = () => all;
  /** Null until it is here. Only `wanted` loads it. */
  const use = (wanted: boolean): T | null => {
    useEffect(() => {
      if (wanted) void load().catch(() => {});
    }, [wanted]);
    return useSyncExternalStore(subscribe, loaded, loaded);
  };
  return { load, use };
}

const general = library(async () => (await import("./allIcons")).icons as Icons);
const logos = library(async (): Promise<Logos> => (await import("./allLogos")).logos);
export const loadIcons = general.load;
export const loadLogos = logos.load;

/** An icon by its saved name: `brand:youtube`, `logo:steam`, `lucide:Gift` or the partner's `own:<file>` (useOwnPictures loads it). One this app does not know is a globe. */
export function BlockIcon({ name, className }: { name: string; className?: string }) {
  const [kind, id = ""] = name.split(":");
  const icons = general.use(kind === "lucide");
  const brands = logos.use(kind === "logo");
  const size = cn("size-4 shrink-0", className);
  if (kind === "brand" && id === "kick") return <KickMark className={cn(size, "fill-current")} />;
  if (kind === "brand" && Object.hasOwn(SOCIAL_NAMES, id)) return <SocialIcon platform={id as LinkPlatform} className={size} />;
  if (kind === "own" && id.endsWith(".png"))
    return (
      <span aria-hidden className={cn(size, "inline-block")} style={{ background: `${pictureVar(name)} center / contain no-repeat` }} />
    );
  // Holds the place until the icons arrive.
  if ((kind === "lucide" && !icons) || (kind === "logo" && !brands)) return <span aria-hidden className={size} />;
  if (kind === "logo" && brands && Object.hasOwn(brands, id))
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden className={size}>
        <path d={brands[id]!.path} />
      </svg>
    );
  const Icon = (kind === "lucide" && icons && Object.hasOwn(icons, id) && icons[id]) || Globe;
  return <Icon className={size} aria-hidden />;
}

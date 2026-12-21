import { useState } from "react";
import { cn } from "@/lib/cn";

interface AvatarProps {
  src: string | null;
  name: string;
  size: number;
  /** Draws the green live ring. */
  live?: boolean;
  className?: string;
}

export function Avatar({ src, name, size, live = false, className }: AvatarProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = src !== null && src !== failedSrc;
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-raised",
        live ? "ring-2 ring-signal ring-offset-2 ring-offset-ink" : "ring-1 ring-white/[0.06]",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {showImage ? (
        <img
          src={src}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className="size-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <span
          className="flex size-full items-center justify-center bg-gradient-to-br from-seam-strong to-raised font-semibold text-mist uppercase"
          style={{ fontSize: size * 0.42 }}
          aria-hidden
        >
          {name.slice(0, 1)}
        </span>
      )}
    </span>
  );
}

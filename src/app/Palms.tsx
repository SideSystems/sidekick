import { useEffect, useRef } from "react";

/** One palm: where its trunk stands (0–1 of the width), how tall (0–1 of the height, or px when above 1) and its lean in px. */
export interface PalmSpot {
  x: number;
  height: number;
  lean: number;
}

/**
 * Palm silhouettes on a canvas filling its parent, the same shapes as the sunset loading screen (public/splash-palms.js).
 * Trunks stand on the bottom edge; redrawn when the box changes size.
 */
export function Palms({ spots, color, className }: { spots: readonly PalmSpot[]; color: string; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      const { width, height } = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(dpr, dpr);
      ctx.fillStyle = ctx.strokeStyle = color;
      const base = height + 6;
      for (const spot of spots) {
        const x = spot.x * width;
        const h = spot.height > 1 ? spot.height : spot.height * height;
        const tx = x + spot.lean;
        const ty = base - h;
        ctx.lineWidth = Math.max(2, h * 0.05);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(x, base);
        ctx.quadraticCurveTo(x + spot.lean * 0.2, base - h * 0.5, tx, ty);
        ctx.stroke();
        for (let i = 0; i < 9; i++) {
          const a = -Math.PI * 0.95 + (i / 8) * Math.PI * 0.9 + (i % 2 ? 0.08 : -0.05);
          const len = h * (0.42 + (i % 3) * 0.06);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.quadraticCurveTo(
            tx + Math.cos(a) * len * 0.55,
            ty + Math.sin(a) * len * 0.6 - len * 0.12,
            tx + Math.cos(a) * len,
            ty + Math.sin(a) * len * 0.55 + len * 0.35,
          );
          ctx.quadraticCurveTo(tx + Math.cos(a) * len * 0.5, ty + Math.sin(a) * len * 0.45, tx, ty);
          ctx.fill();
        }
      }
    };
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [spots, color]);
  return <canvas ref={ref} aria-hidden className={className ?? "absolute inset-0 size-full"} />;
}

import { useRef, type ReactElement } from "react";
import { t } from "@/i18n";
import { MAX_ZOOM, moved, type Crop } from "./looks";
import { FADE, OwnBackground } from "./SupporterCard";

const STEP = 8;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
};

/** The person's own background in the shape the card shows it: dragged and enlarged until the right part shows. */
export function BackgroundCrop({ crop, onChange }: { crop: Crop; onChange(crop: Crop): void }): ReactElement {
  const last = useRef<[number, number] | null>(null);
  const move = (box: HTMLElement, dx: number, dy: number) => {
    const picture = box.querySelector<HTMLImageElement | HTMLVideoElement>("img, video");
    if (!picture) return;
    const size: [number, number] =
      picture instanceof HTMLVideoElement ? [picture.videoWidth, picture.videoHeight] : [picture.naturalWidth, picture.naturalHeight];
    if (size[0]) onChange(moved(crop, size, [box.clientWidth, box.clientHeight], dx, dy));
  };
  const drop = () => {
    last.current = null;
  };
  return (
    <div className="flex max-w-[380px] flex-col gap-2.5">
      <div
        role="group"
        tabIndex={0}
        aria-label={t("Position of the background. Move it with the arrow keys")}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          last.current = [event.clientX, event.clientY];
        }}
        onPointerMove={(event) => {
          if (!last.current) return;
          const [x, y] = last.current;
          last.current = [event.clientX, event.clientY];
          move(event.currentTarget, event.clientX - x, event.clientY - y);
        }}
        onPointerUp={drop}
        onPointerCancel={drop}
        onKeyDown={(event) => {
          const by = ARROWS[event.key];
          if (!by) return;
          event.preventDefault();
          move(event.currentTarget, ...by);
        }}
        // As wide and high as the background of a card.
        className="relative aspect-[380/290] cursor-grab touch-none overflow-hidden rounded-lg bg-graphite ring-1 ring-white/[0.06] select-none active:cursor-grabbing"
      >
        <div className="pointer-events-none absolute inset-0" style={{ maskImage: FADE, WebkitMaskImage: FADE }}>
          <OwnBackground key={crop.id} id={crop.id} waiting crop={crop} />
        </div>
      </div>
      <label className="flex items-center gap-3 text-xs text-mist">
        {t("Zoom")}
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={crop.zoom}
          onChange={(event) => onChange({ ...crop, zoom: Number(event.target.value) })}
          className="min-w-0 flex-1 accent-signal"
        />
        <span className="w-10 text-right font-mono text-fog tabular">{Math.round(crop.zoom * 100)}%</span>
      </label>
      <p className="text-2xs leading-snug text-fog">
        {t("Drag the picture to choose what shows, then save the look. You can change it at any time, without a new approval.")}
      </p>
    </div>
  );
}

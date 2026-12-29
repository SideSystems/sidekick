import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Ban, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { useUploadHost } from "@/features/sidepicker/uploadHost";
import { isMedia } from "./mediaUploads";

/** `dragover` comes several times a second while files are held over the window; silence means they are gone. */
const GONE_MS = 700;
/** Below this only the icon and one line fit: the message box alone, under the streams of a multistream. */
const LOW_PX = 220;

interface Drag {
  /** The pointer is over the chat. */
  over: boolean;
  /** There is a picture or a video among the files. */
  usable: boolean;
  box: { left: number; top: number; width: number; height: number };
}

/**
 * While files from the computer are dragged over the window, the chat around `anchor` (its `data-chat-drop`) shows that they can be
 * dropped there, and takes them.
 */
export function MediaDropZone({ anchor, onFiles }: { anchor: RefObject<HTMLElement | null>; onFiles(files: File[]): void }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const host = useUploadHost();
  const latest = useRef(onFiles);
  latest.current = onFiles;

  useEffect(() => {
    // A picture of the page itself being dragged also counts as a file.
    let internal = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const zoneBox = () => {
      const zone = anchor.current?.closest("[data-chat-drop]");
      const box = zone?.getBoundingClientRect();
      return zone && box && box.width > 0 ? { zone, box } : null;
    };
    const hide = () => {
      clearTimeout(timer);
      setDrag(null);
    };
    const holdsFiles = (event: DragEvent) => !internal && event.dataTransfer?.types.includes("Files") === true;
    const onDragStart = () => (internal = true);
    const onDragEnd = () => (internal = false);
    const onDragOver = (event: DragEvent) => {
      const found = holdsFiles(event) ? zoneBox() : null;
      if (!found || !event.dataTransfer) return;
      event.preventDefault();
      const over = found.zone.contains(event.target as Node);
      const usable = [...event.dataTransfer.items].some((item) => item.kind === "file" && isMedia(item.type));
      event.dataTransfer.dropEffect = over && usable ? "copy" : "none";
      const { left, top, width, height } = found.box;
      setDrag((d) =>
        d &&
        d.over === over &&
        d.usable === usable &&
        d.box.left === left &&
        d.box.top === top &&
        d.box.width === width &&
        d.box.height === height
          ? d
          : { over, usable, box: { left, top, width, height } },
      );
      clearTimeout(timer);
      timer = setTimeout(hide, GONE_MS);
    };
    const onDragLeave = (event: DragEvent) => event.relatedTarget === null && hide();
    const onDrop = (event: DragEvent) => {
      const found = holdsFiles(event) ? zoneBox() : null;
      if (!found) return;
      event.preventDefault();
      hide();
      const files = [...(event.dataTransfer?.files ?? [])].filter((file) => isMedia(file.type));
      if (files.length > 0 && found.zone.contains(event.target as Node)) latest.current(files);
    };
    window.addEventListener("dragstart", onDragStart);
    window.addEventListener("dragend", onDragEnd);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("dragstart", onDragStart);
      window.removeEventListener("dragend", onDragEnd);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [anchor]);

  if (!drag) return null;
  const { over, usable, box } = drag;
  const ready = over && usable;
  const low = box.height < LOW_PX;
  const Icon = usable ? Upload : Ban;
  return createPortal(
    <div style={box} className="pointer-events-none fixed z-[60] p-2 motion-safe:animate-[fade-in_120ms_ease-out]">
      <div
        role="status"
        className={cn(
          "flex size-full items-center justify-center gap-3 rounded-2xl border-2 border-dashed px-6 text-center backdrop-blur-sm transition-colors duration-150",
          !low && "flex-col",
          ready ? "border-signal bg-ink/85" : "border-seam-strong bg-ink/75",
        )}
      >
        <span
          className={cn(
            "flex shrink-0 items-center justify-center transition-[scale,background-color,color] duration-200 ease-out-quick",
            low ? "size-8 rounded-lg" : "size-16 rounded-2xl",
            ready ? "scale-110 bg-signal text-ink" : "bg-raised text-mist",
          )}
        >
          <Icon className={cn(low ? "size-4" : "size-7", ready && "motion-safe:animate-bounce")} strokeWidth={2.25} />
        </span>
        <p className="text-sm font-bold text-paper">
          {!usable ? t("Only pictures and videos go here") : over ? t("Drop to upload") : t("Drag it here to the chat")}
        </p>
        {usable && !low && (
          <p className="text-xs leading-snug text-fog">
            {t("It is uploaded to {host} and the link goes into your message. Nothing is sent until you press Enter.", { host })}
          </p>
        )}
      </div>
    </div>,
    document.fullscreenElement ?? document.body,
  );
}

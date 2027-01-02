/** The partner's own icons or pictures, to choose from and to add to. */
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Upload, X } from "lucide-react";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { pictureFile, pictureVar } from "../layout/pictures";
import { Heading, Modal } from "./fields";
import { averageColor, MAX_OF_KIND, mediaError, useMedia, type Media, type MediaKind } from "./media";

/** `onPick` gets the name for the layout. */
export function OwnPictures({ kind, onPick }: { kind: MediaKind; onPick(name: string): void }) {
  const items = useMedia((s) => s.items).filter((m) => m.kind === kind);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    await action().catch((e: unknown) => setError(mediaError(e)));
    setBusy(false);
  };
  const { upload, remove } = useMedia.getState();
  return (
    <section className="flex flex-col gap-2">
      <Heading aside={`${items.length} / ${MAX_OF_KIND}`}>{kind === "icon" ? t("Your icons") : t("Your pictures")}</Heading>
      <ul
        className={cn(
          "grid gap-2 empty:hidden",
          kind === "icon" ? "grid-cols-[repeat(auto-fill,minmax(76px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(150px,1fr))]",
        )}
      >
        {items.map((item) => (
          <Tile
            key={item.id}
            item={item}
            busy={busy}
            onPick={() => onPick(`own:${item.id}`)}
            onRemove={() => void run(() => remove(item.id))}
          />
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3 px-2.5">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void run(() => upload(kind, file));
          }}
        />
        <Button size="sm" disabled={busy || items.length >= MAX_OF_KIND} onClick={() => input.current?.click()}>
          <Upload className="size-3.5" />
          {t("Upload")}
        </Button>
        <p className="min-w-40 flex-1 text-2xs leading-snug text-fog">
          {t("PNG, JPG or WebP. You can use it at once; viewers see it after SideKick approves it.")}
        </p>
      </div>
      {error && (
        <p role="alert" className="px-2.5 text-xs text-alert">
          {error}
        </p>
      )}
    </section>
  );
}

function Tile({ item, busy, onPick, onRemove }: { item: Media; busy: boolean; onPick(): void; onRemove(): void }) {
  const [armed, setArmed] = useState(false);
  const rejected = item.status === "rejected";
  const icon = item.kind === "icon";
  return (
    <li className="group/tile relative">
      <button
        type="button"
        disabled={rejected}
        aria-label={icon ? t("Use this icon") : t("Use this picture")}
        onClick={onPick}
        className="flex w-full flex-col gap-1.5 rounded-2xl p-1.5 text-center text-2xs text-fog transition-colors duration-150 enabled:hover:bg-hover"
      >
        <span
          className={cn("block w-full rounded-xl bg-raised", icon ? "aspect-square" : "aspect-video")}
          style={{
            background: rejected
              ? undefined
              : `${pictureVar(`own:${item.id}`)} center / ${icon ? "60%" : "cover"} no-repeat var(--color-raised)`,
          }}
        />
        {item.status === "pending" && <span className="text-amber">{t("Waits for approval")}</span>}
        {rejected && <span className="text-alert">{t("Not approved")}</span>}
      </button>
      {/* Two clicks: viewers lose it at once. */}
      <button
        type="button"
        disabled={busy}
        aria-label={armed ? t("Really delete?") : t("Remove")}
        onBlur={() => setArmed(false)}
        onClick={() => (armed ? onRemove() : setArmed(true))}
        className={cn(
          "absolute top-2.5 right-2.5 grid h-6 min-w-6 place-items-center rounded-full bg-black/70 text-2xs text-white focus-visible:opacity-100",
          armed ? "px-2" : "opacity-0 group-hover/tile:opacity-100",
        )}
      >
        {armed ? t("Really delete?") : <X className="size-3.5" />}
      </button>
    </li>
  );
}

/** `onPick` also gets the picture's average colour. */
export function PicturePicker({ onPick, onClose }: { onPick(picture: string, color: string): void; onClose(): void }) {
  const client = useQueryClient();
  const [failed, setFailed] = useState(false);
  /** Only the last choice counts, and none once the dialog is closed. */
  const turn = useRef(0);
  useEffect(() => () => void turn.current++, []);
  const pick = async (name: string) => {
    const mine = ++turn.current;
    const id = name.slice("own:".length);
    const waiting = useMedia.getState().items.some((m) => m.id === id && m.status === "pending");
    try {
      const color = await averageColor(new Blob([await client.fetchQuery(pictureFile(id, waiting))]));
      if (mine === turn.current) onPick(name, color);
    } catch {
      if (mine === turn.current) setFailed(true);
    }
  };
  return (
    <Modal title={t("Choose a picture")} onClose={onClose} className="w-[560px]">
      <div className="-mx-2 min-h-0 overflow-y-auto px-2 [scrollbar-width:thin]">
        <OwnPictures kind="picture" onPick={(name) => void pick(name)} />
      </div>
      {failed && (
        <p role="alert" className="text-xs text-alert">
          {t("The picture could not be loaded. Try again.")}
        </p>
      )}
    </Modal>
  );
}

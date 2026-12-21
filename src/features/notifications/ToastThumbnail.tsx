import { useState } from "react";
import { Radio } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import type { AppNotification } from "./notifications";
import { t } from "@/i18n";

/** What the thumbnail shows: the stream's picture, or, once it has failed to load, the streamer's avatar (a radio mark without one). */
export function ThumbnailView({ notification, failed, onError }: { notification: AppNotification; failed: boolean; onError?(): void }) {
  return (
    <span className="relative h-[45px] w-20 shrink-0 overflow-hidden rounded-md bg-raised [[data-bp]_&]:h-[81px] [[data-bp]_&]:w-36 [[data-bp]_&]:rounded-2xl">
      {failed ? (
        <span className="flex size-full items-center justify-center bg-[radial-gradient(90%_120%_at_30%_0%,color-mix(in_srgb,var(--color-signal)_22%,transparent),var(--color-raised))]">
          {notification.imageUrl ? (
            <Avatar src={notification.imageUrl} name={notification.title} size={30} />
          ) : (
            <Radio className="size-5 text-signal" />
          )}
        </span>
      ) : (
        <img src={notification.thumbnailUrl ?? ""} alt="" draggable={false} onError={onError} className="size-full object-cover" />
      )}
      <span className="absolute bottom-1 left-1 rounded-[3px] bg-signal px-1 text-[0.5625rem] leading-[13px] font-bold text-signal-ink [[data-bp]_&]:bottom-2 [[data-bp]_&]:left-2 [[data-bp]_&]:rounded-md [[data-bp]_&]:px-2 [[data-bp]_&]:text-xs [[data-bp]_&]:leading-5">
        {t("LIVE")}
      </span>
    </span>
  );
}

/**
 * The stream's picture with a LIVE mark. The picture can fail to load (Kick has not made it yet, or the request failed): the card then
 * shows the streamer's avatar, or a radio mark, on a green-tinted tile instead of an empty grey box.
 */
export function ToastThumbnail({ notification }: { notification: AppNotification }) {
  const [failed, setFailed] = useState(false);
  return <ThumbnailView notification={notification} failed={failed} onError={() => setFailed(true)} />;
}

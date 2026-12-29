import { CircleAlert, Film, Image as ImageIcon, Square, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { useUploadHost } from "@/features/sidepicker/uploadHost";
import { cancelUpload, dismissUpload, useMediaUploads, type MediaUpload } from "./mediaUploads";

/** Above the message box while files upload: what goes where and how far it is, or why it failed. */
export function UploadCards() {
  const uploads = useMediaUploads((s) => s.uploads);
  return uploads.map((upload) => <UploadCard key={upload.id} upload={upload} />);
}

function UploadCard({ upload: { id, name, video, percent, error } }: { upload: MediaUpload }) {
  const host = useUploadHost();
  const Icon = error !== null ? CircleAlert : video ? Film : ImageIcon;
  const label = percent < 100 ? t("Uploading to {host}…", { host }) : t("Almost done, waiting for the link…");
  return (
    <div className="mb-2 flex items-center gap-3 rounded-xl bg-graphite p-2.5 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]">
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          error !== null ? "bg-alert/10 text-alert" : "bg-signal-soft text-signal",
        )}
      >
        <Icon className="size-[18px]" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="truncate text-xs font-semibold text-paper">{name}</p>
        {error !== null ? (
          <p role="alert" className="text-2xs leading-snug text-alert">
            {error}
          </p>
        ) : (
          <>
            <div className="flex items-baseline justify-between gap-2 text-2xs text-fog">
              <span className="truncate">{label}</span>
              <span className="tabular">{percent} %</span>
            </div>
            <div
              role="progressbar"
              aria-label={label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
              className="h-1.5 overflow-hidden rounded-full bg-white/10"
            >
              <div
                className={cn(
                  "h-full origin-left rounded-full bg-signal transition-transform duration-300 ease-out-quick",
                  percent === 100 && "motion-safe:animate-pulse",
                )}
                style={{ transform: `scaleX(${percent / 100})` }}
              />
            </div>
          </>
        )}
      </div>
      <button
        type="button"
        onClick={() => (error !== null ? dismissUpload(id) : cancelUpload(id))}
        aria-label={error !== null ? t("Close") : t("Stop uploading")}
        title={error !== null ? t("Close") : t("Stop uploading")}
        className="flex size-8 shrink-0 items-center justify-center rounded-md bg-raised text-mist transition-colors hover:bg-alert/15 hover:text-alert"
      >
        {error !== null ? <X className="size-4" /> : <Square className="size-3 fill-current" />}
      </button>
    </div>
  );
}

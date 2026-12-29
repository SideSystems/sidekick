import { useSettings } from "@/features/settings/settings";

/** The site files are uploaded to, by name. */
export function useUploadHost(): string {
  return useSettings((s) =>
    s.uploaderPreset === "custom" && URL.canParse(s.uploaderCustomUrl) ? new URL(s.uploaderCustomUrl).host : "kappalol.com",
  );
}

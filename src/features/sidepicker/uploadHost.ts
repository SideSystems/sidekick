import { useSettings, type Settings } from "@/features/settings/settings";

/** The site files are uploaded to, by name. */
const hostOf = (s: Settings): string =>
  s.uploaderPreset === "custom" && URL.canParse(s.uploaderCustomUrl) ? new URL(s.uploaderCustomUrl).host : "kappalol.com";

export const useUploadHost = (): string => useSettings(hostOf);

export const uploadHost = (): string => hostOf(useSettings.getState());

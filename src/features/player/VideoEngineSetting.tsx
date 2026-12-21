import { ChoiceSetting } from "@/features/settings/controls";
import { platform } from "@/lib/platform";
import { t } from "@/i18n";

/** Linux only: whether live Kick streams play through mpv (native) or WebKit's <video>. Read when a stream loads. */
export function VideoEngineSetting() {
  if (platform !== "linux") return null;
  return (
    <ChoiceSetting
      setting="videoEngine"
      label={t("Video engine")}
      hint={t("Native plays live Kick streams through mpv: catching up to live without flicker. Applies to the next stream.")}
      options={[
        { value: "native", label: "Native (mpv)" },
        { value: "webkit", label: "WebKit" },
      ]}
    />
  );
}

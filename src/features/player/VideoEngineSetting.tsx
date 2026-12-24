import { ChoiceSetting } from "@/features/settings/controls";
import { platform } from "@/lib/platform";
import { t } from "@/i18n";

/** Linux only: whether Kick streams and recordings play through mpv (native) or WebKit's <video>. Read when one loads. */
export function VideoEngineSetting() {
  if (platform !== "linux") return null;
  return (
    <ChoiceSetting
      setting="videoEngine"
      label={t("Video engine")}
      hint={t(
        "Native plays Kick streams and recordings through mpv: catching up to live without flicker. Applies to the next one you open.",
      )}
      options={[
        { value: "native", label: "Native (mpv)" },
        { value: "webkit", label: "WebKit" },
      ]}
    />
  );
}

import { useEffect } from "react";
import { Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/Button";
import { duckLiveAudio } from "@/features/player/playbackStats";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";

type StreamSoundSetting = "clipWatchStreamSound" | "clipCreateStreamSound";

/** In a clip's window: whether the stream behind it keeps its sound. The same choice as in Settings → Playback; mutes the stream while off. */
export function StreamSoundButton({ setting }: { setting: StreamSoundSetting }) {
  const on = useSettings((s) => s[setting]);
  useEffect(() => (on ? undefined : duckLiveAudio()), [on]);
  const Icon = on ? Volume2 : VolumeX;
  return (
    <Button
      variant="secondary"
      aria-pressed={on}
      title={
        on ? t("The stream keeps its sound. Click to mute it while this window is open.") : t("The stream is muted. Click to hear it too.")
      }
      onClick={() => updateSettings({ [setting]: !on })}
    >
      <Icon className="size-4" />
      {t("Stream sound")}
    </Button>
  );
}

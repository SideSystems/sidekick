import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { Button } from "@/components/Button";
import { ChoiceSetting, Section, Toggle } from "@/features/settings/controls";
import { ReleaseNotes } from "./ReleaseNotes";
import { checkForUpdates, installUpdate, previewUpdate, useUpdates } from "./updates";
import { previewWhatsNew } from "./whatsNew";
import { closeSettings } from "@/app/ui";
import { t } from "@/i18n";

export function UpdatesSection() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void getVersion().then(setVersion, () => undefined);
  }, []);
  const { phase, info, error, upToDate, disabled } = useUpdates();

  let status = version ? t("Version {version}", { version: version }) : "Version …";
  if (phase === "checking") status += " · Checking…";
  else if (phase === "available" && info) status += t(" · Version {version} is available", { version: info.version });
  else if (phase === "installing") status += " · Installing, SideKick will restart";
  else if (phase === "error") status += ` · ${error ?? t("The update failed")}`;
  else if (disabled) status += t(" · Updates are off in development builds");
  else if (upToDate) status += " · You're up to date";

  return (
    <Section title={t("Automatic updates")}>
      <ChoiceSetting
        setting="updateMode"
        label={t("New versions")}
        hint={t("Automatic installs a new version only while no stream is open, a moment after the last one closes")}
        options={[
          { value: "auto", label: "Automatic" },
          { value: "notify", label: "Ask me" },
          { value: "off", label: "Off" },
        ]}
      />
      <Toggle
        setting="telemetry"
        label={t("Anonymous usage count")}
        hint={t(
          "Sends a random id and the version every few hours so the developer can see how many people use SideKick. No account, name or IP is stored",
        )}
      />
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="min-w-0 text-xs text-fog">{status}</span>
        {phase === "available" ? (
          <Button size="sm" variant="primary" onClick={() => void installUpdate()}>
            {info?.installable === false ? t("Download") : t("Update and restart")}
          </Button>
        ) : (
          <Button size="sm" onClick={() => void checkForUpdates()} disabled={phase === "checking" || phase === "installing"}>
            {t("Check for updates")}
          </Button>
        )}
      </div>
      {phase === "available" && info?.notes ? <ReleaseNotes notes={info.notes} /> : null}
    </Section>
  );
}

/** Settings → Advanced: the update alert and the post-update dialog, shown with made-up content. */
export function UpdatePreviews() {
  return (
    <Section title={t("Update previews")}>
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex flex-col gap-0.5">
          {t("Preview a new version")}
          <span className="text-2xs text-fog">{t("Shows the alert and the button in the top bar as if version 9.9.9 was out")}</span>
        </span>
        <Button size="sm" onClick={previewUpdate}>
          {t("Show preview")}
        </Button>
      </div>
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        <span className="flex flex-col gap-0.5">
          {t("Preview the update notes")}
          <span className="text-2xs text-fog">{t("The dialog that opens after an update, with sample notes")}</span>
        </span>
        <Button
          size="sm"
          onClick={() => {
            closeSettings();
            previewWhatsNew();
          }}
        >
          {t("Show dialog")}
        </Button>
      </div>
    </Section>
  );
}

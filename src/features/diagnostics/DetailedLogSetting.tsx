import { useEffect, useState } from "react";
import { Button } from "@/components/Button";
import { SwitchRow } from "@/features/settings/controls";
import { call } from "@/lib/ipc";
import { t } from "@/i18n";

interface Status {
  /** What this run started with. */
  active: boolean;
  /** What the next start will use. */
  saved: boolean;
}

export function DetailedLogView({ status, onChange }: { status: Status; onChange(enabled: boolean): void }) {
  return (
    <div className="flex flex-col gap-2">
      <SwitchRow
        label="Detailed logging"
        hint="Records more about the player, graphics and performance. Turn it on, restart, repeat the problem and send the report. Then turn it off again."
        checked={status.saved}
        onChange={onChange}
      />
      {status.saved !== status.active && (
        <div className="flex items-center justify-between gap-4 rounded-lg bg-ink px-3 py-2 text-xs text-fog">
          {status.saved ? t("Restart the app to record everything.") : t("Restart the app to stop recording the details.")}
          <Button size="sm" variant="primary" onClick={() => void call("app_restart")}>
            {t("Restart now")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** More in the log for finding a bug. The log level changes at once, the rest after a restart (`detailed_log.rs`). */
export function DetailedLogSetting() {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    void call<Status>("detailed_log_status").then(setStatus, () => undefined);
  }, []);

  if (!status) return null;
  const change = (enabled: boolean) => void call<Status>("detailed_log_set", { enabled }).then(setStatus, () => undefined);
  return <DetailedLogView status={status} onChange={change} />;
}

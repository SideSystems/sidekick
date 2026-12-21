import { useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { describeError, toKickError } from "@/kick/errors";
import { saveAppCredentials } from "./session";
import { t } from "@/i18n";

const FIELD =
  "h-9 w-full rounded-lg border border-seam bg-ink px-3 font-mono text-xs text-paper outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-fog focus:border-signal-line focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-signal)_8%,transparent)]";

/** Credentials are verified with Kick before they're stored in the OS secret store. */
export function AppCredentialsForm({ submitLabel }: { submitLabel: string }) {
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await saveAppCredentials(clientId, clientSecret);
      setClientSecret("");
    } catch (e) {
      const kickError = toKickError(e);
      setError(
        kickError.kind === "auth_failed"
          ? t("Kick rejected these credentials. Check the Client ID and Client Secret.")
          : describeError(kickError),
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-xs text-mist">
        {t("Client ID")}
        <input value={clientId} onChange={(e) => setClientId(e.target.value)} className={FIELD} spellCheck={false} autoComplete="off" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-mist">
        {t("Client Secret")}
        <input
          type="password"
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
          className={FIELD}
          autoComplete="off"
        />
      </label>
      {error && <p className="text-xs text-alert">{error}</p>}
      <Button type="submit" variant="primary" disabled={busy || !clientId.trim() || !clientSecret.trim()} className="self-start">
        {busy ? t("Checking with Kick…") : submitLabel}
      </Button>
    </form>
  );
}

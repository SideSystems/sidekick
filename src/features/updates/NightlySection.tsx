import { useEffect, useState } from "react";
import { getIdentifier } from "@tauri-apps/api/app";
import { Bug, Layers, Moon, RefreshCw } from "lucide-react";
import nightlyIcon from "../../../assets/logo-nightly.svg";
import { Button } from "@/components/Button";
import { Section } from "@/features/settings/controls";
import { describeError } from "@/kick/errors";
import { platform } from "@/lib/platform";
import { t } from "@/i18n";
import { installNightly } from "./updates";

const NIGHTLY_IDENTIFIER = "systems.side.sidekick.nightly";

const FEATURES = [
  { icon: Moon, title: "New version every day", text: "You get new features before everyone else." },
  { icon: Layers, title: "Separate app", text: "Own settings and sign-in. This SideKick does not change." },
  { icon: RefreshCw, title: "Updates by itself", text: "You do not have to download anything again." },
  { icon: Bug, title: "May have bugs", text: "If something does not work, use this SideKick." },
] as const;

/** Settings → Updates: SideKick Nightly, offered as a second app. Hidden inside Nightly itself. */
export function NightlySection() {
  const [stable, setStable] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void getIdentifier().then(
      (id) => setStable(id !== NIGHTLY_IDENTIFIER),
      () => undefined,
    );
  }, []);
  if (!stable) return null;

  const windows = platform === "windows";
  const install = async () => {
    setBusy(true);
    setError(null);
    try {
      await installNightly();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section>
      <div className="flex items-center gap-4">
        <img src={nightlyIcon} alt="" className="size-14 shrink-0 rounded-[0.875rem] shadow-lg shadow-black/40" />
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold tracking-[-0.01em] text-paper">SideKick Nightly</h2>
            <span className="rounded-full bg-[#9333ff]/15 px-2 py-0.5 text-2xs font-medium text-[#c9a2ff]">{t("Preview")}</span>
          </div>
          <p className="text-2xs leading-snug text-fog">{t("A test version of SideKick with the latest changes.")}</p>
        </div>
      </div>
      <ul className="grid grid-cols-2 @max-2xl:grid-cols-1 gap-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-3 rounded-lg bg-white/[0.02] p-3 ring-1 ring-white/[0.04]">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/[0.04] text-mist">
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[0.8125rem] text-paper">{t(title)}</span>
              <span className="text-2xs leading-snug text-fog">{t(text)}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2">
        <span className={error ? "text-2xs text-live" : "text-2xs text-fog"} role={error ? "alert" : undefined}>
          {error ?? (windows ? t("You can uninstall it any time in Windows settings.") : t("Opens the download page."))}
        </span>
        <Button size="sm" variant="primary" onClick={() => void install()} disabled={busy}>
          {busy ? t("Downloading…") : windows ? t("Install Nightly") : t("Download Nightly")}
        </Button>
      </div>
    </Section>
  );
}

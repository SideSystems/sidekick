import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { openExternal } from "@/lib/open";
import { SideKickLogo } from "@/components/SideKickLogo";
import { Avatar } from "@/components/Avatar";
import { DEVELOPER } from "@/app/developer";
import { Section } from "./controls";
import { t } from "@/i18n";

/** Brand glyphs: GitHub from Simple Icons (CC0), Kick's own K from its logo. */
export const BRAND_ICONS = {
  github: {
    viewBox: "0 0 24 24",
    path: "M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12",
  },
  kick: {
    viewBox: "0 0 21 24",
    path: "M0 .028h7.7v5.32h2.561v-2.66h2.562V.028h7.7v7.996H17.96v2.66h-2.562v2.66h2.562v2.66h2.562V24h-7.699v-2.66h-2.562v-2.66H7.7V24H0V.028Z",
  },
} as const;

/** The top of Settings → About: the logo, the version and who made the app. */
export function AboutHero() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void getVersion().then(setVersion, () => undefined);
  }, []);

  return (
    <Section title={t("About SideKick")}>
      <div className="flex flex-col items-start gap-3">
        <div className="flex items-center gap-3 text-paper">
          <SideKickLogo height={30} />
        </div>
        <p className="font-mono text-xs text-mist tabular">{version ? t("Version {version}", { version: version }) : t("Version …")}</p>
        <p className="max-w-prose text-xs text-fog">
          {t("A desktop app for watching Kick: its own player, live chat, follows and notifications. Not affiliated with Kick.")}
        </p>
      </div>
      <div className="flex flex-col gap-2 border-t border-seam pt-3.5">
        <p className="text-2xs font-semibold tracking-[0.06em] text-fog uppercase">{t("Developer")}</p>
        <div className="flex items-center gap-3">
          <Avatar src={DEVELOPER.avatarUrl} name={DEVELOPER.name} size={40} />
          <div className="flex min-w-0 flex-col gap-0.5">
            <p className="text-[0.8125rem] font-medium text-paper">{DEVELOPER.name}</p>
            <p className="text-xs text-fog">{DEVELOPER.tagline}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          {DEVELOPER.links.map((link) => (
            <button
              key={link.url}
              type="button"
              onClick={() => void openExternal(link.url)}
              className={`inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-medium ${KEY_BASE} ${KEY_NEUTRAL}`}
            >
              <svg
                viewBox={BRAND_ICONS[link.icon].viewBox}
                fill="currentColor"
                aria-hidden
                className={link.icon === "kick" ? "h-3.5 w-auto text-signal" : "size-4"}
              >
                <path d={BRAND_ICONS[link.icon].path} />
              </svg>
              {t(link.label)}
            </button>
          ))}
        </div>
      </div>
    </Section>
  );
}

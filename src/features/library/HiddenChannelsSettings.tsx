import { keyOf, parseChannelKey } from "@/lib/channelKey";
import { Avatar } from "@/components/Avatar";
import { Section } from "@/features/settings/controls";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { useAllFollows } from "./library";
import { t } from "@/i18n";

/** The channels hidden from the sidebar (its right-click menu), each with a button that brings it back. */
export function HiddenChannelsSettings() {
  const hidden = useSettings((s) => s.hiddenChannels);
  const known = new Map(useAllFollows().map((f) => [keyOf(f), f]));
  const unhide = (key: string) => updateSettings({ hiddenChannels: useSettings.getState().hiddenChannels.filter((k) => k !== key) });

  return (
    <Section title={t("Hidden channels")}>
      <p className="text-xs text-fog">
        {t("Right-click a channel in the sidebar and pick Hide from sidebar. It stays followed, only the sidebar leaves it out.")}
      </p>
      {hidden.length === 0 ? (
        <p className="text-xs text-fog">{t("No hidden channels.")}</p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {hidden.map((key) => {
            const follow = known.get(key);
            const name = follow?.name ?? parseChannelKey(key).slug;
            return (
              <li key={key} className="flex items-center gap-2.5 rounded-lg bg-ink/60 px-2 py-1.5 text-xs text-paper">
                <Avatar src={follow?.avatarUrl ?? null} name={name} size={24} />
                <span className="min-w-0 flex-1 truncate font-semibold">
                  {name}
                  {follow?.platform === "twitch" && <span className="ml-1.5 font-normal text-fog">Twitch</span>}
                </span>
                <button
                  type="button"
                  onClick={() => unhide(key)}
                  aria-label={t("Show {name} in the sidebar", { name })}
                  className="rounded-md px-2 py-1 text-fog transition-colors hover:bg-hover hover:text-paper"
                >
                  {t("Show")}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

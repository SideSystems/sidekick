import type { ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Award, House, Music } from "lucide-react";
import { Button } from "@/components/Button";
import { Section } from "@/features/settings/controls";
import { closeSettings } from "@/app/ui";
import { describeError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { PartnerBadge, PartnerSeal } from "./PartnerBadge";
import { BackgroundsAdmin } from "@/features/supporters/BackgroundsAdmin";
import { PartnerAdmin } from "./PartnerAdmin";
import { BadgesAdmin } from "@/features/badges/BadgesAdmin";
import { PARTNER_STATUS, usePartnerMe } from "./partners";
import { openPartnerWizard } from "./partnerWizardStore";

/** Settings → SideKick Partner: where the streamer stands, what partners get, and (for admins) the applications. */
export function PartnerSettings() {
  const me = usePartnerMe();
  const client = useQueryClient();
  const status = me.data?.status ?? null;
  const approved = status === "approved";
  const disconnect = useMutation({
    mutationFn: () => call("partners_discord_remove"),
    onSettled: () => {
      void client.invalidateQueries({ queryKey: ["partner-me"] });
      void client.invalidateQueries({ queryKey: ["partners"] });
    },
  });
  const open = () => {
    closeSettings();
    openPartnerWizard("settings");
  };
  const [headline, line] = PARTNER_STATUS[status ?? "none"];
  return (
    <>
      <Section>
        <div className="flex items-center gap-4">
          <PartnerSeal decorative className={cn("size-11", !approved && "opacity-35 grayscale")} />
          <div className="min-w-0 flex-1">
            <h3 className="font-display text-base font-semibold tracking-[-0.01em] text-paper">{t(headline)}</h3>
            <p className="mt-0.5 text-[0.8125rem] text-mist">{t(line)}</p>
          </div>
          {!approved && (
            <Button size="sm" variant="primary" onClick={open}>
              {status === "pending" ? t("Open") : t("Become a partner")}
            </Button>
          )}
        </div>
        {me.error && <p className="text-[0.8125rem] text-live">{describeError(me.error)}</p>}
      </Section>

      <Section title={approved ? t("What you get") : t("What partners get")}>
        <Perk
          icon={<Award />}
          title={t("A badge by your name")}
          text={t("On your channel and on your stream cards, for everyone on SideKick.")}
        >
          <PartnerBadge size="inline" />
        </Perk>
        <Perk
          icon={<House />}
          title={t("First on Home")}
          text={t("When you're live, your stream comes before Kick's recommendations for everyone on SideKick.")}
        >
          {approved && <Active />}
        </Perk>
        <Perk
          icon={<Music />}
          title={t("Your music under the stream")}
          text={
            approved && me.data?.discordId
              ? t("Your Spotify is connected. Viewers see what you listen to under your stream.")
              : t("Viewers see the song you're listening to on Spotify, through your Discord.")
          }
        >
          {approved &&
            (me.data?.discordId ? (
              <Button size="sm" disabled={disconnect.isPending} onClick={() => disconnect.mutate()}>
                {t("Disconnect")}
              </Button>
            ) : (
              <Button size="sm" variant="primary" onClick={open}>
                {t("Connect")}
              </Button>
            ))}
        </Perk>
        {disconnect.error && <p className="text-[0.8125rem] text-live">{describeError(disconnect.error)}</p>}
        <p className="text-2xs text-fog">{t("More benefits will come over time.")}</p>
      </Section>

      {me.data?.isAdmin && (
        <>
          <PartnerAdmin />
          <BackgroundsAdmin />
          <BadgesAdmin />
        </>
      )}
    </>
  );
}

/** One thing partners get: its icon, name and line, with its state or action on the right. */
function Perk({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3.5 rounded-lg bg-white/[0.025] px-3.5 py-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-md bg-signal/[0.12] text-signal [&>svg]:size-4">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] font-semibold text-paper">{title}</p>
        <p className="mt-0.5 text-2xs leading-snug text-fog">{text}</p>
      </div>
      {children && <div className="shrink-0">{children}</div>}
    </div>
  );
}

function Active() {
  return (
    <span className="inline-flex items-center gap-1.5 text-2xs font-semibold text-signal">
      <span className="size-1.5 rounded-full bg-signal" />
      {t("Active")}
    </span>
  );
}

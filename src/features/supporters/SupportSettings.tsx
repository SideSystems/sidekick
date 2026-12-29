import type { ReactElement } from "react";
import { useMutation } from "@tanstack/react-query";
import { useSettingsDialog } from "@/app/ui";
import { Button } from "@/components/Button";
import { Skeleton } from "@/components/Skeleton";
import { signIn, useSession } from "@/features/auth/session";
import { Section, SwitchRow, Toggle } from "@/features/settings/controls";
import { useSettings } from "@/features/settings/settings";
import { t, tn } from "@/i18n";
import { cn } from "@/lib/cn";
import { startTwitchSignIn, useTwitchSession } from "@/platforms/twitch/session";
import { ART } from "./art";
import { Chances } from "./BoxOpening";
import { openBoxes } from "./BoxOverlay";
import { BOX_MINUTES } from "./boxTime";
import { CardPreview } from "./CardPreview";
import { LookEditor, startLook } from "./LookEditor";
import {
  openPortal,
  openShop,
  ownPreview,
  supportCopy,
  supportError,
  useBoxMinutes,
  useMySupport,
  useSaveSupport,
  useSwitchesSaving,
  type MySupport,
} from "./mySupport";
import type { Supporter } from "./supporters";

/** Settings → Support: where the person's support stands, their look, and who sees it. */
export function SupportSettings(): ReactElement {
  const user = useSession((s) => s.user);
  const signedIn = useSession((s) => s.phase === "signed_in");
  const { data: me, error, isLoading, refetch } = useMySupport();
  const editing = useSettingsDialog((s) => s.look);
  const setEditing = (look: boolean) => useSettingsDialog.setState({ look });
  const switching = useSwitchesSaving();
  const preview = ownPreview(me);
  const name = user?.name ?? "NightOwl";
  const avatarUrl = user?.avatarUrl ?? null;

  if (!signedIn) {
    return (
      <Section>
        <Status preview={preview} name={name} avatarUrl={avatarUrl}>
          <h3 className="text-lg leading-snug font-semibold text-paper">{t("Your support belongs to your Kick account")}</h3>
          <p className="mt-1.5 text-[0.8125rem] text-mist">{t("Sign in with Kick to support SideKick or to manage your support.")}</p>
          <div className="mt-4">
            <Button variant="primary" onClick={() => void signIn()}>
              {t("Sign in with Kick")}
            </Button>
          </div>
        </Status>
      </Section>
    );
  }
  // The editor copies the look when it opens, so a switch flipped just before has to be in it.
  if (isLoading || (editing && switching)) return <Skeleton className="h-56 rounded-xl" />;
  if (!me) {
    return (
      <Section>
        <p role="alert" className="text-[0.8125rem] text-mist">
          {supportError(error)}
        </p>
        <Button size="sm" className="self-start" onClick={() => void refetch()}>
          {t("Try again")}
        </Button>
      </Section>
    );
  }
  if (editing) return <LookEditor me={me} preview={preview} name={name} avatarUrl={avatarUrl} onBack={() => setEditing(false)} />;

  const active = me.activeUntil !== null;
  return (
    <>
      <Section>
        <Status preview={preview} name={name} avatarUrl={avatarUrl} faded={me.state === "ended"}>
          <Standing me={me} />
        </Status>
      </Section>
      <Section>
        <div className="flex items-center justify-between gap-4 text-[0.8125rem] text-mist">
          <span className="flex min-w-0 flex-col gap-0.5">
            {active ? t("My look") : t("Try the looks")}
            <span className="text-2xs leading-snug text-fog">{t("Colours, name, picture, frame and background of your card")}</span>
          </span>
          <Button size="sm" onClick={() => setEditing(true)}>
            {active ? t("Edit") : t("Try")}
          </Button>
        </div>
        {me.state !== "none" && <Switches me={me} active={active} />}
      </Section>
      {(active || me.boxes > 0) && <DailyBox me={me} active={active} />}
    </>
  );
}

/** Today's minutes, the boxes that wait, and the way to open them. */
function DailyBox({ me, active }: { me: MySupport; active: boolean }) {
  const counting = useSettings((s) => s.countBoxTime);
  const minutes = useBoxMinutes(me);
  return (
    <Section title="Daily box">
      {active && (
        <Toggle
          setting="countBoxTime"
          label="Count my time for boxes"
          hint="An hour with SideKick a day earns a box. Every five minutes the app says only that you are here, never what you watch"
        />
      )}
      <div className="flex items-center gap-5 @max-2xl:flex-col @max-2xl:items-start">
        <div className="flex w-full min-w-0 flex-1 flex-col gap-2">
          {active && (counting || minutes > 0) && (
            <>
              <p className="text-[0.8125rem] text-mist tabular">
                {minutes === BOX_MINUTES ? t("Today's box is yours") : t("Today {minutes} of 60 minutes", { minutes })}
              </p>
              <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-hover">
                <span
                  className="block h-full origin-left rounded-full bg-signal"
                  style={{ transform: `scaleX(${minutes / BOX_MINUTES})` }}
                />
              </span>
            </>
          )}
          <Chances />
          {!active && <p className="text-xs text-mist">{t("Boxes you earned wait until you support SideKick again.")}</p>}
        </div>
        <Button variant={me.boxes > 0 ? "primary" : "secondary"} disabled={!active || me.boxes === 0} onClick={openBoxes}>
          {me.boxes > 0 ? t("Open a box ({count})", { count: me.boxes }) : t("No box yet")}
        </Button>
      </div>
    </Section>
  );
}

function Status(props: { preview: Supporter; name: string; avatarUrl: string | null; faded?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-7 @max-2xl:flex-col @max-2xl:items-start">
      <div className={cn("shrink-0", props.preview.look.frame in ART && "mx-5 mt-10 mb-6", props.faded && "opacity-60 grayscale")}>
        <CardPreview
          supporter={props.preview}
          name={props.name}
          avatarUrl={props.avatarUrl}
          scale={props.preview.look.frame in ART ? 0.6 : 0.66}
        />
      </div>
      <div className="min-w-0 flex-1">{props.children}</div>
    </div>
  );
}

function Standing({ me }: { me: MySupport }) {
  const copy = supportCopy(me);
  const open = useMutation({ mutationFn: (where: "shop" | "portal") => (where === "shop" ? openShop() : openPortal()) });
  return (
    <>
      <h3 className={cn("text-lg leading-snug font-semibold", me.state === "failed" ? "text-amber" : "text-paper")}>{copy.title}</h3>
      {copy.line && <p className="mt-1.5 text-[0.8125rem] text-mist">{copy.line}</p>}
      {me.totalDays > 0 && (
        <p className="mt-1.5 text-xs text-fog">{tn(me.totalDays, "{count} day of support in total", "{count} days of support in total")}</p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {copy.buttons.map(({ label, opens, main }) => (
          <Button key={label} variant={main ? "primary" : "secondary"} disabled={open.isPending} onClick={() => open.mutate(opens)}>
            {label}
          </Button>
        ))}
      </div>
      <p className="mt-3 text-2xs leading-snug text-fog">{copy.hint}</p>
      {open.error && (
        <p role="alert" className="mt-2 text-xs text-live">
          {supportError(open.error)}
        </p>
      )}
    </>
  );
}

function Switches({ me, active }: { me: MySupport; active: boolean }) {
  const twitch = useTwitchSession((s) => s.phase);
  const { save, saving, now } = useSaveSupport(me);
  return (
    <>
      <SwitchRow
        label={t("Show that I support SideKick")}
        hint={t("Off, nobody sees your heart, colour or card")}
        checked={!now.badgeHidden}
        onChange={(on) => save.mutate({ badgeHidden: !on })}
      />
      {active && !now.badgeHidden && (
        <>
          <SwitchRow
            label={t("Heart by my name")}
            hint={t("In chat, on your card and as a badge on your channel")}
            checked={startLook(now).heart}
            disabled={saving}
            onChange={(heart) => save.mutate({ look: { ...startLook(me), heart } })}
          />
          <SwitchRow
            label={t("Colour my name")}
            hint={t("Off, your name keeps its 7TV paint or chat colour")}
            checked={startLook(now).nameColor}
            disabled={saving}
            onChange={(nameColor) => save.mutate({ look: { ...startLook(me), nameColor } })}
          />
        </>
      )}
      {active && (
        <SwitchRow
          label={t("Line by my messages")}
          hint={t("A thin line in your colour at the edge of what you write")}
          checked={now.accent}
          onChange={(accent) => save.mutate({ accent })}
        />
      )}
      {now.onTwitch || twitch === "signed-in" ? (
        <SwitchRow
          label={t("Show it on Twitch too")}
          hint={
            now.onTwitch && me.twitchLogin ? t("As {login}", { login: me.twitchLogin }) : t("People with SideKick see it in Twitch chats")
          }
          checked={now.onTwitch}
          onChange={(onTwitch) => save.mutate({ onTwitch })}
        />
      ) : (
        <div className="flex items-center justify-between gap-4 text-[0.8125rem] text-mist">
          <span className="flex min-w-0 flex-col gap-0.5">
            {t("Show it on Twitch too")}
            <span className="text-2xs leading-snug text-fog">{t("Sign in to Twitch first, so that we know the account is yours")}</span>
          </span>
          <Button size="sm" disabled={twitch === "pending"} onClick={() => void startTwitchSignIn()}>
            {t("Sign in to Twitch")}
          </Button>
        </div>
      )}
      {active && (
        <SwitchRow
          label={t("Show me among the supporters")}
          hint={t("Your Kick name and how long you have supported, in About SideKick and on our website, where anybody can see them")}
          checked={now.listed}
          onChange={(listed) => save.mutate({ listed })}
        />
      )}
      {save.error && (
        <p role="alert" className="text-xs text-live">
          {supportError(save.error)}
        </p>
      )}
    </>
  );
}

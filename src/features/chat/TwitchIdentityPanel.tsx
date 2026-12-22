import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { Check } from "@/components/animate-ui/icons/check";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { openExternal } from "@/lib/open";
import { platform } from "@/lib/platform";
import { parseChannelKey } from "@/lib/channelKey";
import { describeError, toKickError } from "@/kick/errors";
import { COLOR_SCOPE, getTwitchColor, setTwitchColor, TWITCH_COLORS } from "@/platforms/twitch/chatColor";
import { startTwitchSignIn, useTwitchScope, useTwitchSession } from "@/platforms/twitch/session";
import { applyOwnTwitchColor, refreshOwnTwitchBadges, useOwnTwitchBadges } from "./twitchChatBuffer";
import { t } from "@/i18n";

/** The viewer's name in Twitch chat: its colour is changed here, its badges in Twitch's own chat. */
export function TwitchIdentityPanel({ channelKey }: { channelKey: string }) {
  const session = useTwitchSession();
  const allowed = useTwitchScope(COLOR_SCOPE);
  const client = useQueryClient();
  const badges = useOwnTwitchBadges(channelKey);
  const userId = session.phase === "signed-in" ? session.userId : null;
  const color = useQuery({
    queryKey: ["twitch-color", userId],
    queryFn: () => getTwitchColor(userId as string),
    enabled: userId !== null,
    staleTime: 60_000,
    retry: false,
  });
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (session.phase !== "signed-in")
    return (
      <Button size="sm" variant="primary" disabled={session.phase === "pending"} onClick={() => void startTwitchSignIn()}>
        {session.phase === "pending" ? t("Confirm the code on Twitch…") : t("Sign in to Twitch")}
      </Button>
    );

  const current = draft ?? color.data ?? "";
  const same = (hex: string) => current.toLowerCase() === hex.toLowerCase();
  const pick = (hex: string) => {
    setSaved(false);
    setError(null);
    setDraft(hex);
  };
  const save = async () => {
    if (!draft || saving) return;
    setSaving(true);
    setError(null);
    try {
      await setTwitchColor(draft);
      client.setQueryData(["twitch-color", userId], draft);
      applyOwnTwitchColor(draft);
      setDraft(null);
      setSaved(true);
    } catch (failure) {
      // Twitch answers 400 to a colour of one's own without Turbo or Prime.
      setError(
        toKickError(failure).status === 400 ? t("Only Twitch Turbo and Prime can use a colour of their own.") : describeError(failure),
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-9 items-center justify-end gap-1.5 rounded-lg bg-ink/60 px-3 py-2 text-[0.8125rem]">
        <span className="mr-auto text-2xs text-fog">{t("Preview")}</span>
        {badges.map((badge) => (
          <img key={badge.name} src={badge.imageUrl} alt={badge.name} title={badge.name} draggable={false} className="h-4 w-auto" />
        ))}
        <span className="font-semibold" style={{ color: current || undefined }}>
          {session.login}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-2xs font-semibold tracking-wide text-fog uppercase">{t("Name colour")}</p>
        {allowed ? (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {TWITCH_COLORS.map(({ name, hex }) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => pick(hex)}
                  aria-label={hex}
                  aria-pressed={same(hex)}
                  title={hex}
                  style={{ backgroundColor: hex }}
                  className="flex size-6 items-center justify-center rounded-md text-white ring-1 ring-white/10 transition-transform hover:scale-110"
                >
                  {same(hex) && <Check animateOnHover animateOnTap className="size-3.5" strokeWidth={3} />}
                </button>
              ))}
              <label className="flex items-center gap-1.5 text-2xs text-fog">
                <input
                  type="color"
                  value={/^#[0-9a-f]{6}$/i.test(current) ? current : "#9146ff"}
                  onChange={(e) => pick(e.target.value)}
                  className={cn("size-6 cursor-pointer rounded-md bg-transparent")}
                />
                {t("Your own (Turbo and Prime)")}
              </label>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <Button size="sm" variant="primary" disabled={draft === null || saving} onClick={() => void save()}>
                {saving ? t("Saving…") : t("Save")}
              </Button>
              {draft !== null && !saving && (
                <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                  {t("Discard")}
                </Button>
              )}
              {saved && draft === null && <span className="text-2xs text-signal">{t("Saved")}</span>}
            </div>
          </>
        ) : (
          <TwitchReconnect reason={t("To change the colour here, sign in to Twitch once more and allow it.")} />
        )}
        {(error ?? color.error) && (
          <p className="text-xs text-alert" role="alert">
            {error ?? describeError(color.error)}
          </p>
        )}
      </div>
      <BadgesOnTwitch login={parseChannelKey(channelKey).slug} />
    </div>
  );
}

/** Signed in before SideKick asked for this permission: Twitch gives it only with a new sign-in. */
export function TwitchReconnect({ reason }: { reason: string }) {
  return (
    <div className="flex items-center gap-2 text-xs text-fog">
      <span className="min-w-0 flex-1">{reason}</span>
      <Button size="sm" variant="primary" onClick={() => void startTwitchSignIn()}>
        {t("Sign in again")}
      </Button>
    </div>
  );
}

/** Twitch gives apps no way to choose badges, so its own chat opens in an app window (on Linux in the browser). */
function BadgesOnTwitch({ login }: { login: string }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const inApp = platform !== "linux";
  const choose = async () => {
    setOpen(true);
    setFailed(false);
    try {
      if (inApp) {
        await call("open_twitch_chat", { login });
        refreshOwnTwitchBadges();
      } else await openExternal(`https://www.twitch.tv/popout/${login}/chat`);
    } catch {
      setFailed(true);
    } finally {
      setOpen(false);
    }
  };
  return (
    <div className="flex flex-col items-start gap-1.5">
      <p className="text-2xs font-semibold tracking-wide text-fog uppercase">{t("Badges")}</p>
      <p className="text-xs text-fog">{t("Twitch's chat opens: click the badge next to its message box and choose.")}</p>
      <Button size="sm" onClick={() => void choose()}>
        {!inApp && <ExternalLink className="size-3.5" />}
        {t("Choose badges")}
      </Button>
      {open && inApp && <p className="text-xs text-fog">{t("When you're done, close the Twitch window.")}</p>}
      {failed && (
        <p className="text-xs text-alert" role="alert">
          {t("Couldn't open Twitch.")}
        </p>
      )}
    </div>
  );
}

import { useState, type FormEvent } from "react";
import { Button } from "@/components/Button";
import { describeError } from "@/kick/errors";
import { cn } from "@/lib/cn";
import { channelKey, type Platform } from "@/lib/channelKey";
import { resolveTwitchChannel, twitchLoginFrom } from "@/platforms/twitch/channel";
import { startTwitchSignIn, useTwitchSession } from "@/platforms/twitch/session";
import { follow, isFollowing, normalizeSlug, resolveChannelIdentity } from "./library";
import { t } from "@/i18n";

export function AddChannelForm({ autoFocus = false }: { autoFocus?: boolean }) {
  const [value, setValue] = useState("");
  const [platform, setPlatform] = useState<Platform>("kick");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const twitch = useTwitchSession((s) => s.phase);

  const onChange = (next: string) => {
    setValue(next);
    // A pasted twitch.tv link picks Twitch by itself.
    if (/twitch\.tv\//i.test(next)) setPlatform("twitch");
    else if (/kick\.com\//i.test(next)) setPlatform("kick");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const slug = platform === "twitch" ? twitchLoginFrom(value) : normalizeSlug(value);
    if (!slug) {
      setMessage({
        text:
          platform === "twitch"
            ? t("Enter a Twitch channel name or a twitch.tv link.")
            : t("Enter a channel name, like “xqc”, or a kick.com link."),
        error: true,
      });
      return;
    }
    if (isFollowing(channelKey(platform, slug))) {
      setMessage({ text: t("You already follow {slug}.", { slug: slug }), error: false });
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const identity = platform === "twitch" ? await resolveTwitchChannel(slug) : await resolveChannelIdentity(slug);
      if (!identity) {
        setMessage({ text: t("No channel called “{slug}”.", { slug: slug }), error: true });
        return;
      }
      await follow(identity);
      setValue("");
      setMessage({ text: t("Following {name}.", { name: identity.name }), error: false });
    } catch (error) {
      setMessage({ text: describeError(error), error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <div role="radiogroup" aria-label={t("Platform")} className="flex h-9 shrink-0 rounded-lg border border-seam bg-ink p-0.5">
          {(["kick", "twitch"] as const).map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={platform === p}
              onClick={() => setPlatform(p)}
              className={cn(
                "rounded-md px-2.5 text-xs font-semibold transition-colors duration-150",
                platform === p ? (p === "twitch" ? "bg-[#9146FF] text-white" : "bg-signal text-ink") : "text-fog hover:text-paper",
              )}
            >
              {p === "kick" ? "Kick" : "Twitch"}
            </button>
          ))}
        </div>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={platform === "twitch" ? t("Channel name or twitch.tv link") : t("Channel name or kick.com link")}
          aria-label={t("Channel to follow")}
          autoFocus={autoFocus}
          spellCheck={false}
          className="h-9 min-w-0 flex-1 rounded-lg border border-seam bg-ink px-3 text-[0.8125rem] text-paper outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-fog focus:border-signal-line focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-signal)_8%,transparent)]"
        />
        <Button type="submit" variant="primary" disabled={busy || value.trim() === ""}>
          {busy ? t("Adding…") : t("Follow")}
        </Button>
      </div>
      {message && <p className={message.error ? "text-xs text-alert" : "text-xs text-fog"}>{message.text}</p>}
      {platform === "twitch" && twitch !== "signed-in" && (
        <p className="text-xs text-fog">
          {twitch === "pending" ? (
            t("Confirm the code on Twitch…")
          ) : (
            <button type="button" className="text-[#a970ff] underline-offset-2 hover:underline" onClick={() => void startTwitchSignIn()}>
              {t("Sign in to Twitch to bring in the channels you follow there")}
            </button>
          )}
        </p>
      )}
    </form>
  );
}

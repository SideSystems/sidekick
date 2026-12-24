import { KEY_BASE, KEY_PRIMARY } from "@/components/buttonStyles";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { ExternalLink } from "@/components/animate-ui/icons/external-link";
import { Heart } from "@/components/animate-ui/icons/heart";
import { openExternal } from "@/lib/open";
import { useNow } from "@/components/useNow";
import { describeRules, followersLabel, followGate, type ChatRules, type FollowGate } from "@/kick/chatRules";
import { follow, useLibrary } from "@/features/library/library";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { t } from "@/i18n";

/** "unknown": follows aren't synced with Kick, so we can't tell; Kick decides on send. */
export type Gate = FollowGate | { kind: "unknown" };

/** Followers-only status for this user, re-evaluated when a wait period ends. */
export function useFollowGate(slug: string, rules: ChatRules): Gate {
  const key = slug.toLowerCase();
  const follow = useLibrary((s) => s.follows.find((f) => f.slug.toLowerCase() === key));
  const onKick = useLibrary((s) => s.source === "kick");
  const [, rerender] = useState(0);
  const gate: Gate = onKick
    ? followGate(rules, { following: follow !== undefined, followedAt: follow?.followedAt }, Date.now())
    : rules.followersOnly
      ? { kind: "unknown" }
      : { kind: "open" };
  const waitUntil = gate.kind === "wait" ? gate.until : 0;

  useEffect(() => {
    if (waitUntil === 0) return;
    const timer = setTimeout(() => rerender((n) => n + 1), Math.max(0, waitUntil - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [waitUntil]);

  return gate;
}

export function RulesStrip({
  slug,
  rules,
  gate,
  identity,
}: {
  slug: string;
  rules: ChatRules;
  gate: Gate;
  identity: ChannelIdentity | null;
}) {
  const followers = followersLabel(rules);
  const labels = [...(followers && gate.kind !== "open" ? [followers] : []), ...describeRules(rules)];
  if (labels.length === 0) return null;

  return (
    <div className="mb-2 flex items-center gap-1.5">
      <ShieldCheck className="size-3.5 shrink-0 text-fog" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-wrap gap-1">
        {labels.map((label) => (
          <span key={label} className="rounded-full bg-raised px-2 py-0.5 text-2xs text-mist">
            {t(label)}
          </span>
        ))}
      </div>
      {gate.kind === "must_follow" && identity && <FollowToChat identity={identity} />}
      {gate.kind === "wait" && <FollowWait until={gate.until} />}
      {gate.kind === "unknown" && (
        <button
          type="button"
          onClick={() => void openExternal(`https://kick.com/${encodeURIComponent(slug)}`)}
          className="inline-flex shrink-0 items-center gap-1 rounded px-1 text-2xs font-medium text-signal hover:text-signal-hover"
          title={t("Follow this channel on kick.com")}
        >
          {t("Follow on Kick")}
          <ExternalLink animateOnHover animateOnTap className="size-3" />
        </button>
      )}
    </div>
  );
}

function FollowToChat({ identity }: { identity: ChannelIdentity }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const onFollow = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await follow(identity);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={() => void onFollow()}
      disabled={busy}
      className={`inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-2xs disabled:opacity-60 ${KEY_BASE} ${KEY_PRIMARY}`}
      title={failed ? t("Following failed — try again") : t("Follow on Kick to chat")}
    >
      <Heart animateOnHover animateOnTap className="size-3" />
      {failed ? t("Retry") : t("Follow")}
    </button>
  );
}

function FollowWait({ until }: { until: number }) {
  const now = useNow();
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  const label =
    seconds >= 3600
      ? `${Math.ceil(seconds / 3600)} h`
      : seconds >= 60
        ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
        : `${seconds}s`;
  return (
    <span className="shrink-0 text-2xs text-mist" title={t("Kick requires following for a while before chatting")}>
      {t("Chat in")} <span className="font-mono tabular text-paper">{t(label)}</span>
    </span>
  );
}

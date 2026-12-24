import { startTwitchSignIn, useTwitchSession } from "@/platforms/twitch/session";
import { parseChannelKey } from "@/lib/channelKey";
import { useEffect, useRef } from "react";
import { CelebrationCard } from "./CelebrationCard";
import { Button } from "@/components/Button";
import { logInfo } from "@/lib/logger";
import { UnbanAppeal } from "./UnbanAppeal";
import { hasRestrictions, OPEN_CHAT } from "@/kick/chatRules";
import { useFinishSigningInHint } from "@/features/auth/kickSession";
import { signIn, useSession } from "@/features/auth/session";
import { useLiveChatRules, useWebChannel } from "@/features/channel/useWebChannel";
import { useSettled } from "@/hooks/useSettled";
import { useLibrary } from "@/features/library/library";
import type { ChannelIdentity } from "@/lib/channelIdentity";
import { rateLimitFor } from "./rateLimit";
import { useChannelMe } from "@/features/emotes/useChannelMe";
import { t } from "@/i18n";
import { useChatLock } from "./composer/chatLock";
import { type Gate, useFollowGate, RulesStrip } from "./composer/chatGate";
import { Composer } from "./composer/Composer";

/**
 * Sending uses the official API (`chat:write`); the message then arrives via
 * the socket. Chat rules (followers/subscribers/emotes-only, slow mode) come
 * from the channel data and explain refusals before and after they happen.
 */
export function ChatInput({
  slug,
  identity,
  chatters,
  quickBar = true,
}: {
  slug: string;
  identity: ChannelIdentity | null;
  /** Usernames of recent messages, oldest first (for @ completion). */
  chatters: () => string[];
  /** The quick emotes and pinned copypastas above the box; SideChat can leave them out. */
  quickBar?: boolean;
}) {
  const phase = useSession((s) => s.phase);
  const finishHint = useFinishSigningInHint("…");
  const channel = useWebChannel(slug);
  const liveRules = useLiveChatRules(slug, useSettled(slug, 2_000));
  const rules = liveRules.data ?? channel.data?.chatRules ?? OPEN_CHAT;
  const followGate = useFollowGate(slug, rules);
  const me = useChannelMe(slug);
  const moderator = me.data?.moderator ?? false;
  // Moderators and the broadcaster chat whatever the followers-only rule says. Until Kick has told us
  // the role, nothing is blocked either (a moderator would see "follow to chat" for a moment otherwise).
  const gate: Gate = moderator || me.isLoading ? { kind: "open" } : followGate;
  // A blocked composer is the thing users report; the state it was decided on explains it.
  useEffect(() => {
    if (followGate.kind === "open" && gate.kind === "open") return;
    logInfo(
      `chat gate: ${slug} gate=${gate.kind} follow=${followGate.kind} followersOnly=${rules.followersOnly ? `${rules.followersOnly.minFollowMinutes}min` : "no"} moderator=${moderator} roleLoading=${me.isLoading} followsFromKick=${useLibrary.getState().source === "kick"}`,
    );
  }, [slug, gate.kind, followGate.kind, moderator, me.isLoading, rules.followersOnly?.minFollowMinutes]);
  const { lock, checkBan } = useChatLock(slug, me.data?.ban ?? null);
  // A Twitch channel: the composer needs the Twitch sign-in, not Kick's.
  const twitch = parseChannelKey(slug).platform === "twitch";
  const twitchPhase = useTwitchSession((s) => s.phase);
  // Kept here: signing in again takes the composer away for a while, and what was typed must still be there after.
  const savedDraft = useRef("");
  const canWrite = twitch ? twitchPhase === "signed-in" : phase === "signed_in";

  return (
    <div className="p-3 pt-2">
      {hasRestrictions(rules) && <RulesStrip slug={slug} rules={rules} gate={gate} identity={identity} />}
      {phase === "signed_in" && lock === null && me.data?.celebration && channel.data?.chatroomId !== undefined && (
        // Keyed by the celebration: a new one starts open, whatever happened to the last.
        <CelebrationCard key={me.data.celebration.id} slug={slug} chatroomId={channel.data.chatroomId} celebration={me.data.celebration} />
      )}
      {canWrite && !twitch && lock?.permanent && <UnbanAppeal slug={slug} />}
      {canWrite ? (
        <Composer
          savedDraft={savedDraft}
          slug={slug}
          broadcasterUserId={identity?.userId ?? null}
          rules={rules}
          refreshRules={liveRules.refetch}
          blocked={gate.kind === "must_follow" || gate.kind === "wait" || lock !== null}
          lock={lock}
          checkBan={checkBan}
          chatters={chatters}
          quickBar={quickBar}
          rateLimit={rateLimitFor(moderator, rules.slowModeSeconds)}
        />
      ) : twitch ? (
        <Button variant="primary" className="w-full" onClick={() => void startTwitchSignIn()} disabled={twitchPhase === "pending"}>
          {twitchPhase === "pending" ? t("Confirm the code on Twitch…") : t("Sign in to Twitch to chat")}
        </Button>
      ) : (
        <Button variant="primary" className="w-full" onClick={() => void signIn()} disabled={phase === "signing_in" || phase === "setup"}>
          {phase === "signing_in" ? finishHint : t("Sign in to chat")}
        </Button>
      )}
    </div>
  );
}

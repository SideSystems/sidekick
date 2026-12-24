import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Lock } from "@/components/animate-ui/icons/lock";
import { useNow } from "@/components/useNow";
import { formatDuration } from "@/lib/format";
import type { ChatBan } from "@/kick/unofficial/kickEmotes";
import { useSession } from "@/features/auth/session";
import { useLiveChat } from "../liveChat";
import { t } from "@/i18n";

/**
 * Timed out or banned here: the composer locks. The state comes from Kick's
 * `me` for this channel, re-read when chat reports a ban or unban of us, when a
 * timeout runs out, and when a send is refused (`checkBan`).
 */
export function useChatLock(slug: string, ban: ChatBan | null): { lock: ChatBan | null; checkBan(): void } {
  const queryClient = useQueryClient();
  const myId = useSession((s) => s.user?.id ?? null);
  const buffer = useLiveChat((s) => (s.slug === slug ? s.buffer : null));
  const [, bump] = useState(0);
  const checkBan = () => void queryClient.invalidateQueries({ queryKey: ["channel-me", slug] });

  useEffect(() => {
    if (!buffer || myId === null) return;
    return buffer.onModeration((event) => {
      if (event.userId === myId) void queryClient.invalidateQueries({ queryKey: ["channel-me", slug] });
    });
  }, [buffer, myId, slug, queryClient]);

  const expiresAt = ban && !ban.permanent ? ban.expiresAt : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = setTimeout(
      () => {
        bump((n) => n + 1);
        void queryClient.invalidateQueries({ queryKey: ["channel-me", slug] });
      },
      Math.max(0, expiresAt - Date.now()) + 300,
    );
    return () => clearTimeout(timer);
  }, [expiresAt, slug, queryClient]);

  const active = ban !== null && (ban.permanent || (ban.expiresAt ?? 0) > Date.now());
  return { lock: active ? ban : null, checkBan };
}

/** The locked box's placeholder, like kick.com: what happened and, for a timeout, how long is left. */
export function LockPlaceholder({ ban }: { ban: ChatBan }) {
  const now = useNow();
  const seconds = ban.expiresAt === null ? 0 : Math.max(0, Math.ceil((ban.expiresAt - now) / 1000));
  return (
    <span className="flex items-center gap-2 text-alert">
      <Lock animateOnHover animateOnTap className="size-3.5 shrink-0" />
      {ban.permanent ? (
        t("You're banned from this chat")
      ) : (
        <>
          {t("You're timed out ·")} <span className="font-mono tabular">{formatDuration(seconds)}</span>
        </>
      )}
    </span>
  );
}

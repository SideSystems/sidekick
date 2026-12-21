import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { useNow } from "@/components/useNow";
import { describeError } from "@/kick/errors";
import { listUnbanRequests, resolveUnbanRequest } from "@/kick/unofficial/unbanRequests";
import { formatAgo } from "@/lib/format";
import { useModeration } from "@/features/chat/useModeration";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { t } from "@/i18n";

/** Banned viewers asking to be let back in: unban them, or say no. For the broadcaster and the channel's moderators alike. */
export function UnbanRequestsBody({ slug }: { slug: string }) {
  const { can } = useModeration(slug);
  const channelId = useWebChannel(slug).data?.channelId;
  const now = useNow();
  const queryClient = useQueryClient();
  const queryKey = ["unban-requests", channelId];
  const queue = useQuery({
    queryKey,
    queryFn: () => listUnbanRequests(channelId!),
    enabled: can && channelId !== undefined,
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
  const resolve = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "approved" | "rejected" }) => resolveUnbanRequest(channelId!, id, status),
    onSettled: () => void queryClient.invalidateQueries({ queryKey }),
  });
  if (!can)
    return (
      <p className="p-4 text-xs text-fog">
        {t("Moderator tools need a moderator or broadcaster role in this channel and the kick.com sign-in.")}
      </p>
    );
  if (queue.isPending) return <p className="p-4 text-center text-xs text-fog">{t("Loading…")}</p>;
  if (queue.error)
    return (
      <p role="alert" className="p-4 text-xs text-alert">
        {describeError(queue.error)}
      </p>
    );
  const { requests, open } = queue.data;
  if (requests.length === 0) return <p className="p-4 text-center text-xs text-fog">{t("No unban requests waiting.")}</p>;
  return (
    <div>
      <div className="sticky top-0 z-10 flex min-h-11 items-center border-b border-seam bg-graphite px-3.5 py-2 text-xs text-mist">
        {t("Waiting: {count}", { count: open })}
      </div>
      {resolve.error && (
        <p role="alert" className="border-b border-seam px-3.5 py-2 text-2xs text-alert">
          {describeError(resolve.error)}
        </p>
      )}
      <ul className="flex flex-col gap-2 p-2.5">
        {requests.map((r) => {
          const busy = resolve.isPending && resolve.variables?.id === r.id;
          return (
            <li key={r.id} className="flex flex-col gap-2 rounded-xl bg-raised/50 p-3 ring-1 ring-white/[0.05]">
              <div className="flex items-center gap-2.5">
                <Avatar src={r.avatarUrl} name={r.username} size={28} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-paper">{r.username}</span>
                    <time dateTime={new Date(r.at).toISOString()} className="shrink-0 text-2xs text-fog">
                      {formatAgo(r.at, now)}
                    </time>
                  </span>
                  {r.bannedBy && (
                    <span className="truncate text-2xs text-fog">
                      {r.bannedAt
                        ? t("Banned by {name} {ago}", { name: r.bannedBy, ago: formatAgo(r.bannedAt, now) })
                        : t("Banned by {name}", { name: r.bannedBy })}
                    </span>
                  )}
                </span>
              </div>
              {r.reason && (
                <p className="rounded-lg bg-ink/60 px-2.5 py-1.5 text-xs break-words whitespace-pre-wrap text-paper">{r.reason}</p>
              )}
              <div className="flex justify-end gap-1.5">
                <Button size="sm" disabled={resolve.isPending} onClick={() => resolve.mutate({ id: r.id, status: "rejected" })}>
                  <X className="size-3.5" />
                  {t("Decline")}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  disabled={resolve.isPending}
                  onClick={() => resolve.mutate({ id: r.id, status: "approved" })}
                >
                  <Check className="size-3.5" />
                  {busy && resolve.variables?.status === "approved" ? t("Unbanning…") : t("Unban")}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

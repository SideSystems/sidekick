import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { mergeCommands, usableCommands, type ChannelCommand } from "@/kick/thirdParty/botCommands";
import { getBotrixCommands } from "@/kick/thirdParty/botrixCommands";
import { getBotti2kCommands } from "@/kick/thirdParty/botti2kCommands";
import { getStreamElementsCommands } from "@/kick/thirdParty/streamElementsCommands";

const STALE_MS = 10 * 60_000;

export interface BotCommands {
  /** What this viewer can use, from every bot the channel has. */
  commands: ChannelCommand[];
  /** Nothing has answered yet. */
  loading: boolean;
  /** Every service that was asked failed (none had a plain "no commands" answer). */
  failed: boolean;
  /** Asks every service again. */
  refresh(): void;
}

/**
 * The channel's bot commands from StreamElements, Botrix and botti2K, merged. Each service is its own query, so one being slow or down
 * leaves the others' commands in place; a channel with no bot has an empty list. `kickUserId` is null until the channel is known.
 */
export function useBotCommands(slug: string, kickUserId: number | null, moderator: boolean): BotCommands {
  const key = slug.toLowerCase();
  const queryClient = useQueryClient();
  const streamElements = useQuery({
    queryKey: ["streamelements-commands", key, kickUserId],
    queryFn: () => getStreamElementsCommands(key, kickUserId ?? 0),
    enabled: kickUserId !== null,
    staleTime: STALE_MS,
    retry: 1,
  });
  const botti2k = useQuery({ queryKey: ["botti2k-commands", key], queryFn: () => getBotti2kCommands(key), staleTime: STALE_MS, retry: 1 });
  const botrix = useQuery({ queryKey: ["botrix-commands", key], queryFn: () => getBotrixCommands(key), staleTime: STALE_MS, retry: 1 });

  const seList = streamElements.data;
  const botrixList = botrix.data;
  const botti2kList = botti2k.data;
  const commands = useMemo(
    () => usableCommands(mergeCommands(botti2kList ?? [], seList ?? [], botrixList ?? []), moderator),
    [botti2kList, seList, botrixList, moderator],
  );

  const asked = [streamElements, botrix, botti2k];
  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["streamelements-commands", key] });
    void queryClient.invalidateQueries({ queryKey: ["botrix-commands", key] });
    void queryClient.invalidateQueries({ queryKey: ["botti2k-commands", key] });
  }, [queryClient, key]);

  return { commands, loading: asked.some((q) => q.isPending && q.fetchStatus !== "idle"), failed: asked.every((q) => q.isError), refresh };
}

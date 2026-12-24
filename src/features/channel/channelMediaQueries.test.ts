import { notifyManager, QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { askAgain } from "./channelMediaQueries";

it("a new address of a recording is asked for though the old one is cached, and is on the page when it is said to be there", async () => {
  const client = new QueryClient();
  let asked = 0;
  const observer = new QueryObserver(client, {
    queryKey: ["source"],
    queryFn: () => Promise.resolve(`address ${++asked}`),
    staleTime: 30 * 60_000,
  });
  let shown: string | undefined;
  // As `useQuery` listens.
  const stop = observer.subscribe(notifyManager.batchCalls((result) => (shown = result.data)));
  await vi.waitFor(() => expect(shown).toBe("address 1"));
  await askAgain(() => observer.refetch());
  expect(shown).toBe("address 2");
  stop();
  client.clear();
});

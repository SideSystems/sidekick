import { useQuery } from "@tanstack/react-query";
import { getKicksBalance } from "@/kick/unofficial/kicks";
import { useKickSession } from "@/features/auth/kickSession";

export const KICKS_BALANCE_KEY = ["kicks-balance"] as const;

/** The viewer's KICKs balance (undefined until it is known, and without the kick.com sign-in). Shared by the top bar and the chat. */
export function useKicksBalance(): number | undefined {
  const connected = useKickSession((s) => s.status === "connected");
  return useQuery({
    queryKey: KICKS_BALANCE_KEY,
    queryFn: getKicksBalance,
    enabled: connected,
    staleTime: 30_000,
    refetchInterval: 5 * 60_000,
    retry: false,
  }).data;
}

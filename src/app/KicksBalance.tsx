import { Gem } from "lucide-react";
import { openExternal } from "@/lib/open";
import { call } from "@/lib/ipc";
import { useKicksBalance } from "@/features/chat/useKicksBalance";
import { t } from "@/i18n";

/**
 * The KICKs balance in the top bar, next to the daily reward, like kick.com shows it. A click opens kick.com signed in,
 * in a private app window, where its KICKs button tops up. Hidden without the kick.com sign-in.
 */
export function KicksBalance() {
  const balance = useKicksBalance();
  if (balance === undefined) return null;
  const topUp = () => void call("open_kick_topup").catch(() => openExternal("https://kick.com/"));
  return (
    <button
      type="button"
      onClick={topUp}
      title={t("Your balance: {v1} KICKs · click to top up on kick.com", { v1: balance.toLocaleString() })}
      className="flex h-9 items-center gap-1.5 rounded-lg bg-graphite px-2.5 text-xs font-semibold text-paper ring-1 ring-white/[0.05] transition-colors duration-150 hover:bg-raised hover:ring-signal-line"
    >
      <Gem className="size-4 text-signal" />
      <span className="tabular-nums">{balance.toLocaleString()}</span>
    </button>
  );
}

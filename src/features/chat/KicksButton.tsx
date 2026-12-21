import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Gem } from "lucide-react";
import { X } from "@/components/animate-ui/icons/x";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { formatViewers } from "@/lib/format";
import { logInfo } from "@/lib/logger";
import { getKicksGifts, giftRefusal, sendKicksGift, type KicksGift } from "@/kick/unofficial/kicks";
import { closePointsPanel } from "./pointsPanel";
import { KICKS_BALANCE_KEY, useKicksBalance } from "./useKicksBalance";
import { useKickSession } from "@/features/auth/kickSession";
import { t } from "@/i18n";

/** Gifts at or above this price ask once more before they are sent. */
const CONFIRM_FROM = 1_000;

const kicks = (amount: number) => `${amount.toLocaleString()} ${amount === 1 ? "KICK" : "KICKs"}`;

/**
 * Next to the emote button: the viewer's Kicks balance, and a panel to send the channel a gift. A gift costs money,
 * so it is picked, shown with its price on the send button, and sent with one idempotency key per attempt (a repeated
 * click or a retry after a lost answer can't charge twice). Needs the kick.com sign-in.
 */
export function KicksButton({ channelId, slug, disabled }: { channelId: number | null; slug: string; disabled: boolean }) {
  const connected = useKickSession((s) => s.status === "connected");
  const [open, setOpen] = useState(false);
  const balance = useKicksBalance();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!connected || channelId === null) return null;
  return (
    <div ref={rootRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          closePointsPanel();
          setOpen((value) => !value);
        }}
        aria-label={t("Kicks")}
        aria-expanded={open}
        title={balance === undefined ? t("Send Kicks") : t("Send Kicks · {v1}", { v1: kicks(balance) })}
        className={cn(
          "flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs font-semibold transition-colors duration-150",
          open ? "bg-signal-soft text-signal" : "text-mist hover:bg-hover hover:text-paper",
          disabled && "pointer-events-none opacity-40",
        )}
      >
        <Gem className="size-4 text-signal" />
        <span className="tabular-nums">{balance === undefined ? t("Kicks") : formatViewers(balance)}</span>
      </button>
      {open && <GiftPanel channelId={channelId} slug={slug} balance={balance} onClose={() => setOpen(false)} />}
    </div>
  );
}

function GiftPanel({
  channelId,
  slug,
  balance,
  onClose,
}: {
  channelId: number;
  slug: string;
  balance: number | undefined;
  onClose(): void;
}) {
  const client = useQueryClient();
  const gifts = useQuery({ queryKey: ["kicks-gifts"], queryFn: getKicksGifts, staleTime: 10 * 60_000, retry: false });
  const [picked, setPicked] = useState<KicksGift | null>(null);
  const [message, setMessage] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  /** One key for one attempt: the same gift and message keep it, so a retry is the same charge. */
  const attempt = useRef<{ key: string; gift: string; message: string } | null>(null);

  const choose = (gift: KicksGift) => {
    setPicked(gift);
    setConfirming(false);
    setError(null);
    setSent(null);
    if (gift.messageLimit === 0) setMessage("");
  };

  const short = picked !== null && balance !== undefined && balance < picked.amount;
  const send = async () => {
    if (!picked || sending) return;
    if (picked.amount >= CONFIRM_FROM && !confirming) {
      setConfirming(true);
      return;
    }
    const text = picked.messageLimit > 0 ? message.trim() : "";
    if (attempt.current?.gift !== picked.id || attempt.current.message !== text) {
      attempt.current = { key: crypto.randomUUID(), gift: picked.id, message: text };
    }
    setSending(true);
    setError(null);
    try {
      const next = await sendKicksGift(channelId, picked.id, text, attempt.current.key);
      attempt.current = null;
      logInfo(`kicks: sent ${picked.id} (${picked.amount}) to ${slug}`);
      if (next !== null) client.setQueryData(KICKS_BALANCE_KEY, next);
      else void client.invalidateQueries({ queryKey: KICKS_BALANCE_KEY });
      setSent(t("{name} sent", { name: picked.name }));
      setPicked(null);
      setMessage("");
      setConfirming(false);
    } catch (failure) {
      logInfo(`kicks: gift ${picked.id} to ${slug} failed: ${giftRefusal(failure)}`);
      setError(giftRefusal(failure));
      setConfirming(false);
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-label={t("Send Kicks")}
      className="absolute right-0 bottom-full z-30 mb-2 w-full rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
    >
      <div className="flex items-center gap-2 border-b border-seam px-3 py-2">
        <Gem className="size-4 text-signal" />
        <p className="flex-1 text-xs font-semibold text-paper">{t("Send Kicks")}</p>
        {balance !== undefined && (
          <span className="text-2xs text-mist tabular-nums">
            {t("Balance")} {kicks(balance)}
          </span>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label={t("Close")}
          className="-mr-1 rounded p-0.5 text-fog transition-colors hover:bg-hover hover:text-paper"
        >
          <X animateOnHover animateOnTap className="size-3.5" />
        </button>
      </div>
      <div className="p-2.5">
        {gifts.isPending && <p className="px-1 py-6 text-center text-xs text-fog">{t("Loading gifts…")}</p>}
        {gifts.isError && <p className="px-1 py-6 text-center text-xs text-alert">{t("Couldn't load the gifts.")}</p>}
        {gifts.data && (
          <ul className="grid grid-cols-5 gap-1.5">
            {gifts.data.map((gift) => (
              <li key={gift.id}>
                <button
                  type="button"
                  onClick={() => choose(gift)}
                  aria-pressed={picked?.id === gift.id}
                  title={`${gift.name} · ${kicks(gift.amount)}`}
                  className={cn(
                    "flex w-full flex-col items-center gap-0.5 rounded-lg p-1 ring-1 transition-colors duration-150",
                    picked?.id === gift.id ? "bg-raised ring-signal-line" : "ring-white/[0.06] hover:bg-hover",
                  )}
                >
                  <img
                    src={gift.imageUrl}
                    alt={gift.name}
                    loading="lazy"
                    draggable={false}
                    referrerPolicy="no-referrer"
                    className="size-9 object-contain"
                  />
                  <span className="text-[0.625rem] leading-none font-semibold text-mist tabular-nums">{formatViewers(gift.amount)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {picked && (
          <div className="mt-2.5 flex flex-col gap-2">
            <p className="text-xs text-paper">
              <span className="font-semibold" style={{ color: picked.color }}>
                {picked.name}
              </span>{" "}
              <span className="text-fog">· {kicks(picked.amount)}</span>
            </p>
            {picked.messageLimit > 0 && (
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={picked.messageLimit}
                placeholder={t("Message (up to {messageLimit} characters)", { messageLimit: picked.messageLimit })}
                aria-label={t("Message with the gift")}
                className="h-8 rounded-lg border border-seam bg-ink px-2.5 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
              />
            )}
            <Button variant="primary" size="sm" disabled={sending || short} onClick={() => void send()}>
              {sending
                ? t("Sending…")
                : confirming
                  ? t("Confirm: spend {v1}", { v1: kicks(picked.amount) })
                  : t("Send for {v1}", { v1: kicks(picked.amount) })}
            </Button>
            {short && <p className="text-2xs text-fog">{t("Not enough KICKs for this gift.")}</p>}
          </div>
        )}
        {sent && <p className="mt-2.5 text-xs text-signal">{sent}</p>}
        {error && (
          <p className="mt-2.5 text-xs text-alert" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

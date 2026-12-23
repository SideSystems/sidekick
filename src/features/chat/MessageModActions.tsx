import { useEffect, useRef, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { Ban, Pin, Timer, Trash2, Undo2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { useQuickTimeoutMinutes } from "./modPrefs";
import type { ChatMessage } from "@/kick/types";
import { formatMinutes } from "./useModeration";
import { t } from "@/i18n";

/** What a message row can do for a moderator; one stable object for all rows (see ChatList). */
export interface RowModeration {
  /** Not for yourself, the broadcaster, or (unless you are the broadcaster) other moderators. */
  allows(sender: ChatMessage["sender"]): boolean;
  /** Whether the viewer wrote it: their own messages can be deleted, though nothing else is done to them. */
  own(sender: ChatMessage["sender"]): boolean;
  /** Any message Kick sent in full can be pinned, whoever wrote it. */
  canPin(message: ChatMessage): boolean;
  pin(message: ChatMessage): void;
  timeout(message: ChatMessage, minutes: number): void;
  ban(message: ChatMessage): void;
  /** What the writer is under in this chat now, from the channel's ban list. */
  punishmentOf(sender: ChatMessage["sender"]): "ban" | "timeout" | null;
  /** Lifts their ban or timeout. */
  lift(message: ChatMessage, kind: "ban" | "timeout"): void;
  remove(message: ChatMessage): void;
}

const MENU_LENGTHS = [1, 10, 60, 1_440, 10_080] as const;
const MENU_WIDTH = 150;
const BUTTON = "flex size-6 items-center justify-center rounded-md text-fog transition-colors hover:bg-hover";

/**
 * Timeout, ban and delete next to a message's Reply button, as fits what the writer is under: nothing (timeout, ban),
 * a timeout (ban, lift it) or a ban (unban). Each acts at once, with Undo in the feedback; right-click on Timeout offers
 * other lengths than the one from settings.
 */
export function MessageModActions({
  message,
  moderation,
  punish,
  pin,
  removable,
  quickMinutes: quickMinutesProp,
}: {
  message: ChatMessage;
  moderation: RowModeration;
  punish: boolean;
  pin: boolean;
  /** Offer Delete: with the punishments, or alone on the viewer's own message. */
  removable: boolean;
  quickMinutes?: number;
}) {
  if (quickMinutesProp !== undefined) {
    return (
      <MessageModActionsInner
        message={message}
        moderation={moderation}
        punish={punish}
        pin={pin}
        removable={removable}
        quickMinutes={quickMinutesProp}
      />
    );
  }
  return <MessageModActionsStandalone message={message} moderation={moderation} punish={punish} pin={pin} removable={removable} />;
}

function MessageModActionsStandalone(props: {
  message: ChatMessage;
  moderation: RowModeration;
  punish: boolean;
  pin: boolean;
  removable: boolean;
}) {
  const quickMinutes = useQuickTimeoutMinutes();
  return <MessageModActionsInner {...props} quickMinutes={quickMinutes} />;
}

function MessageModActionsInner({
  message,
  moderation,
  punish,
  pin,
  removable,
  quickMinutes,
}: {
  message: ChatMessage;
  moderation: RowModeration;
  punish: boolean;
  pin: boolean;
  removable: boolean;
  quickMinutes: number;
}) {
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const punishment = punish ? moderation.punishmentOf(message.sender) : null;

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    setMenu(event.currentTarget.getBoundingClientRect());
  };

  return (
    <>
      {pin && (
        <button
          type="button"
          onClick={() => moderation.pin(message)}
          aria-label={t("Pin message")}
          title={t("Pin message")}
          className={cn(BUTTON, "hover:text-signal")}
        >
          <Pin className="size-3.5" />
        </button>
      )}
      {punish && punishment !== null && (
        <button
          type="button"
          onClick={() => moderation.lift(message, punishment)}
          aria-label={
            punishment === "ban"
              ? t("Unban {username}", { username: message.sender.username })
              : t("Lift the timeout of {username}", { username: message.sender.username })
          }
          title={punishment === "ban" ? t("Unban") : t("Lift timeout")}
          className={cn(BUTTON, "hover:text-signal")}
        >
          <Undo2 className="size-3.5" />
        </button>
      )}
      {punish && punishment !== "ban" && (
        <>
          {punishment === null && (
            <button
              type="button"
              onClick={() => moderation.timeout(message, quickMinutes)}
              onContextMenu={openMenu}
              aria-label={t("Time out {username} for {v2}", { username: message.sender.username, v2: formatMinutes(quickMinutes) })}
              title={t("Timeout {v1} · right-click for other lengths", { v1: formatMinutes(quickMinutes) })}
              className={cn(BUTTON, "hover:text-paper")}
            >
              <Timer className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => moderation.ban(message)}
            aria-label={t("Ban {username}", { username: message.sender.username })}
            title={t("Ban")}
            className={cn(BUTTON, "hover:text-alert")}
          >
            <Ban className="size-3.5" />
          </button>
        </>
      )}
      {removable && !message.deleted && (
        <button
          type="button"
          onClick={() => moderation.remove(message)}
          aria-label={t("Delete message")}
          title={t("Delete message")}
          className={cn(BUTTON, "hover:text-alert")}
        >
          <Trash2 className="size-3.5" />
        </button>
      )}
      {menu && (
        <LengthMenu
          anchor={menu}
          onPick={(minutes) => {
            setMenu(null);
            moderation.timeout(message, minutes);
          }}
          onClose={() => setMenu(null)}
        />
      )}
    </>
  );
}

function LengthMenu({ anchor, onPick, onClose }: { anchor: DOMRect; onPick(minutes: number): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    // The list scrolls away from the row it belongs to.
    window.addEventListener("wheel", onClose, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("wheel", onClose);
    };
  }, [onClose]);

  const height = MENU_LENGTHS.length * 28 + 30;
  const left = Math.max(8, Math.min(anchor.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
  const top = anchor.bottom + 4 + height > window.innerHeight - 8 ? Math.max(8, anchor.top - 4 - height) : anchor.bottom + 4;

  return createPortal(
    <div
      ref={ref}
      role="menu"
      data-context-menu
      aria-label={t("Timeout length")}
      style={{ left, top, width: MENU_WIDTH }}
      className="fixed z-50 rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      <p className="px-2.5 pt-1 pb-0.5 text-[0.625rem] font-semibold tracking-[0.08em] text-fog uppercase">{t("Timeout")}</p>
      {MENU_LENGTHS.map((minutes) => (
        <button
          key={minutes}
          type="button"
          role="menuitem"
          onClick={() => onPick(minutes)}
          className="flex h-7 w-full items-center rounded-lg px-2.5 text-left text-xs text-mist hover:bg-hover hover:text-paper"
        >
          {formatMinutes(minutes)}
        </button>
      ))}
    </div>,
    document.body,
  );
}

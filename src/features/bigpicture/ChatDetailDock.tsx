import { useEffect, useRef, useState } from "react";
import { bigPictureActive } from "./bigPicture";
import { t } from "@/i18n";

const ROW = '[data-bp-zone="chat"] [data-bp-row]';

/**
 * Chat in Big Picture, detail panel style: the lines above stay compact, and the message the keyboard is on is shown large down here with
 * what the keys do on it. The panel shows a copy of the message as it is drawn in the list, so badges, emotes and replies come along.
 */
export function ChatDetailDock() {
  const host = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      if (!bigPictureActive() || !(event.target instanceof HTMLElement)) return;
      const row = event.target.closest<HTMLElement>(ROW);
      if (!row || !host.current) return;
      const copy = row.cloneNode(true) as HTMLElement;
      // Only what is read: no key hints, no hover toolbar, and it is not a stop for the arrow keys.
      copy.querySelectorAll(":scope > .bp-acts, :scope > .absolute").forEach((el) => el.remove());
      copy.removeAttribute("data-bp-row");
      copy.removeAttribute("tabindex");
      host.current.replaceChildren(copy);
      setShown(true);
    };
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, []);

  return (
    <div
      aria-hidden
      data-bp-skip
      className="bp-dock mx-3 mb-2 flex min-h-36 flex-col gap-3 rounded-3xl bg-graphite px-5 py-4 ring-1 ring-white/[0.07]"
    >
      <div ref={host} className="bp-dock-body min-h-0 flex-1 overflow-hidden break-words [text-wrap:pretty]" />
      {!shown && <p className="text-base text-fog">{t("Move through the messages with ↑ and ↓ to read them here.")}</p>}
      <div className="mt-auto flex flex-wrap gap-4 text-[0.9375rem] text-mist">
        <span className="inline-flex items-center gap-2">
          <kbd>R</kbd> {t("Reply")}
        </span>
        <span className="inline-flex items-center gap-2">
          <kbd>C</kbd> {t("Copy")}
        </span>
        <span className="inline-flex items-center gap-2">
          <kbd>M</kbd> {t("Mute")}
        </span>
      </div>
    </div>
  );
}

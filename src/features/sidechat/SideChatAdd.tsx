import { useEffect, useId, useRef, useState } from "react";
import { KEY_BASE, KEY_PRIMARY } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import { getChannelByName } from "@/kick/official/channels";
import { addTab, channelSlugFrom, MAX_EXTRA_TABS } from "./sideChatTabs";
import { t } from "@/i18n";

/** Adds another channel's chat as a tab: its name, checked against Kick before the tab opens. */
export function SideChatAdd({
  taken,
  onAdded,
  onClose,
  anchor,
}: {
  taken: readonly string[];
  onAdded(slug: string): void;
  onClose(): void;
  anchor: React.RefObject<HTMLElement | null>;
}) {
  const id = useId();
  const ref = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = taken.length - 1 >= MAX_EXTRA_TABS;

  useEffect(() => {
    input.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        anchor.current?.focus();
      }
    };
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !anchor.current?.contains(target)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [onClose, anchor]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const slug = channelSlugFrom(input.current?.value ?? "");
    if (!slug) {
      setError(t("That is not a channel name. Use the name from the channel's address, like rivercat."));
      return;
    }
    if (taken.includes(slug)) {
      onAdded(slug);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const channel = await getChannelByName(slug);
      if (!channel) {
        setError(t("There is no channel called {slug}.", { slug: input.current?.value.trim() ?? slug }));
        return;
      }
      addTab(channel.slug);
      onAdded(channel.slug);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      ref={ref}
      onSubmit={(event) => void submit(event)}
      className="absolute top-[3.1rem] left-2.5 z-20 w-[min(18rem,calc(100%-1.25rem))] rounded-xl bg-graphite p-3.5 shadow-[var(--shadow-pop)] ring-1 ring-seam-strong"
    >
      <label htmlFor={id} className="mb-2 block text-xs text-fog">
        {t("Open another channel's chat")}
      </label>
      <div className="flex gap-2">
        <input
          ref={input}
          id={id}
          type="text"
          placeholder={t("Channel name")}
          autoComplete="off"
          spellCheck={false}
          disabled={full}
          className="h-9 min-w-0 flex-1 rounded-lg bg-raised px-3 text-[0.8125rem] text-paper ring-1 ring-seam-strong outline-none placeholder:text-fog focus-visible:ring-signal-line"
        />
        <button type="submit" disabled={busy || full} className={cn("h-9 rounded-lg px-3.5 text-[0.8125rem]", KEY_BASE, KEY_PRIMARY)}>
          {t("Add")}
        </button>
      </div>
      {full && (
        <p className="mt-2 text-xs text-amber">
          {t("SideChat holds")} {MAX_EXTRA_TABS} {t("more channels. Close one to add another.")}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-alert">
          {error}
        </p>
      )}
    </form>
  );
}

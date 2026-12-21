import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Gamepad2 } from "lucide-react";
import { useUi } from "@/app/ui";
import { cn } from "@/lib/cn";
import { Button } from "@/components/Button";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { closeBigPictureChoice, setBigPicture } from "./bigPicture";
import { t } from "@/i18n";

/**
 * Asked when Big Picture is switched on: only the look in the current window, or the whole screen. Choosing only marks a picture;
 * Open (or Enter) goes ahead and Cancel (or Esc) leaves things as they were. The answer can be remembered, so the next time it opens at
 * once, and the app can be set to start in it.
 */
export function BigPictureChoice() {
  const open = useUi((s) => s.bigPictureChoice);
  const lastFullscreen = useSettings((s) => s.bigPictureFullscreen);
  const [fullscreen, setFullscreen] = useState(lastFullscreen);
  const [remember, setRemember] = useState(false);
  const [atStart, setAtStart] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<() => void>(() => undefined);

  confirmRef.current = () => {
    updateSettings({
      bigPictureFullscreen: fullscreen,
      ...(remember ? { bigPictureAsk: false } : {}),
      ...(atStart ? { bigPictureAtStart: true } : {}),
    });
    closeBigPictureChoice();
    void setBigPicture(true);
  };

  // Each time it opens it starts from the way it was last opened, with nothing switched on.
  useEffect(() => {
    if (!open) return;
    setFullscreen(useSettings.getState().bigPictureFullscreen);
    setRemember(false);
    setAtStart(false);
    rootRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      if (event.key === "Escape") {
        event.stopPropagation();
        closeBigPictureChoice();
      } else if (event.key === "Enter") {
        // A switch or a button keeps its own Enter; anywhere else it means Open.
        if (active?.closest('[role="switch"], [data-cancel]')) return;
        event.preventDefault();
        event.stopPropagation();
        confirmRef.current();
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        const options = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
        const at = options.indexOf(active as HTMLElement);
        if (at === -1) return;
        event.preventDefault();
        const next = options[(at + (event.key === "ArrowRight" ? 1 : options.length - 1)) % options.length];
        next?.focus();
        next?.click();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Open Big Picture")}
      onClick={closeBigPictureChoice}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-ink/70 backdrop-blur-sm motion-safe:animate-[pop-in_180ms_var(--ease-out-quick)]"
    >
      <div
        ref={rootRef}
        onClick={(event) => event.stopPropagation()}
        className="relative flex w-[860px] max-w-[94vw] flex-col items-center gap-9 overflow-hidden rounded-[32px] bg-gradient-to-b from-[#161b19]/95 to-[#0a0d0c]/95 px-12 py-11 shadow-[0_60px_140px_-30px_#000,inset_0_1px_0_rgb(255_255_255/0.06)] backdrop-blur-2xl"
      >
        <span
          aria-hidden
          className="pointer-events-none absolute -top-24 left-1/2 size-[26rem] -translate-x-1/2 rounded-full bg-signal/15 blur-[100px]"
        />

        <header className="relative flex flex-col items-center gap-3 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-signal text-signal-ink shadow-[0_10px_30px_-8px_color-mix(in_srgb,var(--color-signal)_55%,transparent)]">
            <Gamepad2 className="size-6" />
          </span>
          <h2 className="text-[1.75rem] leading-none font-bold tracking-tight text-paper">{t("How do you want Big Picture?")}</h2>
        </header>

        <div role="radiogroup" aria-label={t("Open Big Picture")} className="relative grid w-full grid-cols-2 gap-10">
          <Pick
            selected={!fullscreen}
            title={t("In this window")}
            hint={t("Only the look changes")}
            onSelect={() => setFullscreen(false)}
            mock={<Mock />}
          />
          <Pick
            selected={fullscreen}
            title={t("Fullscreen")}
            hint={t("The whole screen, like a TV app")}
            onSelect={() => setFullscreen(true)}
            mock={<Mock fullscreen />}
          />
        </div>

        <div className="relative flex flex-wrap justify-center gap-x-9 gap-y-1">
          <Switch checked={remember} onChange={setRemember} label={t("Remember my choice")} />
          <Switch checked={atStart} onChange={setAtStart} label={t("Open the app in Big Picture")} />
        </div>

        <div className="relative flex flex-col items-center gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => confirmRef.current()}
              className="h-11 rounded-xl bg-signal px-7 text-[0.9375rem] font-bold text-signal-ink transition-shadow hover:shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-signal)_25%,transparent),0_12px_30px_-8px_color-mix(in_srgb,var(--color-signal)_60%,transparent)] focus-visible:shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-signal)_25%,transparent),0_12px_30px_-8px_color-mix(in_srgb,var(--color-signal)_60%,transparent)] focus-visible:outline-none"
            >
              {t("Open")}
            </button>
            <Button variant="ghost" data-cancel onClick={closeBigPictureChoice} className="h-11 rounded-xl px-5 text-[0.9375rem]">
              {t("Cancel")}
            </Button>
          </div>
          <div className="flex items-center gap-5 text-xs text-fog">
            <Hint keys="← →" label={t("choose")} />
            <Hint keys="Enter" label={t("open")} />
            <Hint keys="Esc" label={t("cancel")} />
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** A small drawing of the app: the window on a desktop, or the picture filling the screen. */
function Mock({ fullscreen = false }: { fullscreen?: boolean }) {
  const screen = (
    <div className="flex size-full flex-col gap-[6%] bg-[#0c100e] p-[6%]">
      <div className="flex justify-between">
        <span className="h-[5px] w-[18%] rounded-full bg-signal" />
        <span className="h-[5px] w-[26%] rounded-full bg-white/20" />
      </div>
      <div className="relative min-h-0 flex-1 rounded-lg bg-gradient-to-r from-[#2f7a20] via-[#1d4357] to-[#55307a]">
        <span className="absolute bottom-[14%] left-[7%] h-[6px] w-[34%] rounded-full bg-white/85" />
      </div>
      <div className="grid grid-cols-4 gap-[4%]">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="aspect-video rounded-[3px] bg-white/10" />
        ))}
      </div>
    </div>
  );
  if (fullscreen) return <div className="aspect-[16/10] w-full overflow-hidden rounded-2xl">{screen}</div>;
  return (
    <div className="grid aspect-[16/10] w-full place-items-center overflow-hidden rounded-2xl bg-gradient-to-br from-[#1a2433] via-[#2a1c3d] to-[#123022]">
      <div className="flex w-[70%] flex-col overflow-hidden rounded-[10px] shadow-[0_18px_36px_-10px_#000]">
        <div className="flex h-3.5 items-center gap-[3px] bg-[#1d2421] pl-2">
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-1 rounded-full bg-white/30" />
          ))}
        </div>
        <div className="aspect-[16/9.2]">{screen}</div>
      </div>
    </div>
  );
}

function Pick({
  selected,
  title,
  hint,
  onSelect,
  mock,
}: {
  selected: boolean;
  title: string;
  hint: string;
  onSelect(): void;
  mock: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      onFocus={onSelect}
      className={cn(
        "group flex flex-col items-center gap-3.5 transition-[opacity,transform] duration-300 ease-[var(--ease-out-quick)] focus-visible:outline-none",
        selected ? "opacity-100" : "scale-[0.94] opacity-55 hover:opacity-80",
      )}
    >
      <span
        className={cn(
          "block w-full rounded-2xl transition-shadow duration-300",
          selected
            ? "shadow-[0_0_0_3px_var(--color-signal),0_30px_70px_-20px_color-mix(in_srgb,var(--color-signal)_45%,transparent)]"
            : "shadow-[0_20px_40px_-20px_rgb(0_0_0/0.8)]",
        )}
      >
        {mock}
      </span>
      <span className="text-xl font-semibold text-paper">{t(title)}</span>
      <span className="-mt-2.5 text-[0.8125rem] text-fog">{t(hint)}</span>
    </button>
  );
}

function Switch({ checked, onChange, label }: { checked: boolean; onChange(value: boolean): void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="group flex items-center gap-3 py-1 text-sm font-medium text-paper focus-visible:outline-none focus-visible:[&>span:first-child]:ring-2 focus-visible:[&>span:first-child]:ring-signal"
    >
      <span
        className={cn("relative h-[22px] w-10 shrink-0 rounded-full transition-colors duration-200", checked ? "bg-signal" : "bg-white/15")}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 size-[18px] rounded-full shadow transition-transform duration-200 ease-[var(--ease-out-quick)]",
            checked ? "translate-x-[18px] bg-signal-ink" : "bg-white",
          )}
        />
      </span>
      {t(label)}
    </button>
  );
}

function Hint({ keys, label }: { keys: string; label: string }) {
  return (
    <span className="flex items-center gap-2">
      <kbd className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[0.6875rem] text-mist">{keys}</kbd>
      {t(label)}
    </span>
  );
}

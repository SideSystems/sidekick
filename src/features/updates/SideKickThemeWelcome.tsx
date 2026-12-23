import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal, flushSync } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { closeSettings } from "@/app/ui";
import { WindowControls } from "@/app/WindowControls";
import { Button } from "@/components/Button";
import { withViewTransition } from "@/features/multistream/viewTransition";
import { silencePlayers } from "@/features/player/playbackStats";
import { updateSettings, useSettings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { call } from "@/lib/ipc";
import { readPersisted, writePersisted } from "@/lib/persist";
import { ThemeIntro } from "./ThemeIntro";

const STORAGE_KEY = "sidekick-theme-welcome";

/** `alone`: played from the theme picker, for real (its button switches the theme), with nothing after it. */
const useWelcome = create<{ open: boolean; alone: boolean; picture: ImageBitmap | null }>(() => ({
  open: false,
  alone: false,
  picture: null,
}));

/** Opens it over a picture of the window as it is now, which the intro takes apart. Only Windows can take one; elsewhere it does without. */
async function show(alone: boolean): Promise<void> {
  const picture = await Promise.race([
    call<ArrayBuffer>("capture_page")
      .then((bytes) => createImageBitmap(new Blob([bytes], { type: "image/png" })))
      .catch(() => null),
    new Promise<null>((resolve) => setTimeout(resolve, 2500, null)),
  ]);
  useWelcome.setState({ open: true, alone, picture });
}

/** Where it leads when it closes: the rest of the announcements. */
function next(): void {
  void import("./OpenSourceWelcome").then((m) => m.offerOpenSourceWelcome());
}

/** Right after the release notes of the update that brought the SIDEKICK theme: its announcement, once. Whoever wears it already goes on. */
export async function offerSideKickThemeWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen || useSettings.getState().theme === "sidekick") return next();
  await show(false);
}

export function playSideKickThemeWelcome(): void {
  // The settings it is played from close first, so the picture is of the app.
  closeSettings();
  setTimeout(() => void show(true), 350);
}

function close(turnOn: boolean): void {
  const { alone } = useWelcome.getState();
  const leave = () => {
    useWelcome.setState({ open: false, picture: null });
    if (turnOn) updateSettings({ theme: "sidekick" });
  };
  // The window is rebuilt under the dialog, so the two looks fade over each other instead of jumping.
  if (turnOn) withViewTransition(() => flushSync(leave));
  else leave();
  if (alone) return;
  void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  next();
}

/** The theme's own colours (index.css), whatever theme is on. */
const THEME = {
  "--color-ink": "#0a0a0b",
  "--color-graphite": "#111113",
  "--color-raised": "#1d1d20",
  "--color-hover": "#2b2b2f",
  "--color-seam-strong": "#1d1d20",
  "--color-fog": "#95959d",
  "--color-mist": "#b4b4bb",
  "--color-paper": "#f5f5f7",
  "--color-signal": "#18f07f",
  "--color-signal-hover": "#52f7a0",
  // The same as the face: the theme's buttons are flat.
  "--color-signal-dim": "#18f07f",
  "--color-signal-ink": "#06140c",
  "--font-sans": '"Onest", system-ui, sans-serif',
  "--font-display": '"Onest", system-ui, sans-serif',
  fontFamily: '"Onest", system-ui, sans-serif',
} as CSSProperties;

const FEATURES = [
  ["Smooth animations", "Pages, lists and the player flow into each other."],
  ["A rebuilt window", "Navigation is at the top, your channels on the left."],
  ["Clean and black", "No frames and no noise, just streams."],
] as const;

/** The announcement of the SIDEKICK theme: its logo and name put themselves together from dots, then it says what is new. */
export function SideKickThemeWelcome() {
  const open = useWelcome((s) => s.open);
  return open ? createPortal(<Announcement />, document.body) : null;
}

function Announcement() {
  const picture = useWelcome((s) => s.picture);
  const stageRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  // Only the intro is heard until one of the looks is chosen.
  useEffect(() => silencePlayers(), []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && close(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    // The text, not a button: Tab goes on to the buttons from here, and none of them wears a focus ring unasked.
    if (ready) textRef.current?.focus({ preventScroll: true });
  }, [ready]);
  // Each line comes a little after the one above it.
  const line = (order: number) => ({
    className: cn(
      "transition-[opacity,translate] duration-700 ease-out-quick",
      ready ? "opacity-100" : "opacity-0 motion-safe:translate-y-4",
    ),
    style: { transitionDelay: ready ? `${order * 90}ms` : "0ms" },
  });
  return (
    <div
      role="dialog"
      aria-modal="true"
      data-escape-layer
      aria-label={t("The new default look of SideKick")}
      // A click during the intro skips it. Later only the buttons close this: a stray click must not turn the offer down.
      onClick={() => setSkipped(true)}
      style={THEME}
      className={cn("fixed inset-0 z-[190] overflow-y-auto bg-ink", !picture && "motion-safe:animate-[fade-in_300ms_ease-out]")}
    >
      <ThemeIntro picture={picture} stageRef={stageRef} skipped={skipped} onReady={onReady} />
      {/* It covers the top bar, so it brings its own: the window can still be moved, shrunk and closed. */}
      <div
        data-tauri-drag-region
        onClick={(event) => event.stopPropagation()}
        className="fixed inset-x-0 top-0 z-10 flex h-14 items-center justify-end pr-3"
      >
        {/* Until the old window is gone its own are to be seen in its picture. */}
        <div className={cn("h-full transition-opacity duration-500", !ready && "opacity-0")}>
          <WindowControls />
        </div>
      </div>
      <div className="mx-auto flex min-h-full w-[880px] max-w-[92vw] flex-col items-center justify-center py-6 text-center">
        <div ref={stageRef} aria-hidden className="h-[min(340px,44vh)] w-full shrink-0" />
        <div ref={textRef} tabIndex={-1} inert={!ready} className="@container mt-6 flex w-full flex-col items-center outline-none">
          <div {...line(0)}>
            <h2 className="font-display text-[1.75rem] leading-tight font-bold tracking-[-0.02em] text-balance text-paper">
              {t("The new default look of SideKick")}
            </h2>
            <p className="mx-auto mt-2 max-w-[56ch] text-[0.9375rem] leading-relaxed text-pretty text-mist">
              {t("SIDEKICK is our own theme, made to match the logo. New installs start with it and you can turn it on right now.")}
            </p>
          </div>
          <ul className="mt-8 grid w-full gap-x-8 gap-y-4 @[620px]:grid-cols-3">
            {FEATURES.map(([title, detail], i) => (
              <li key={title} {...line(1 + i)}>
                <p className="text-[0.9375rem] font-semibold text-paper">{t(title)}</p>
                <p className="mt-1 text-[0.8125rem] leading-snug text-balance text-fog">{t(detail)}</p>
              </li>
            ))}
          </ul>
          <div {...line(5)}>
            <div className="mt-9 flex flex-wrap items-center justify-center gap-2">
              <Button variant="ghost" onClick={() => close(false)} className="h-11 rounded-full px-6">
                {t("Keep my look")}
              </Button>
              <Button variant="primary" onClick={() => close(true)} className="h-11 rounded-full px-8">
                {t("Turn it on")}
              </Button>
            </div>
            <p className="mt-4 text-xs text-fog">{t("You can change it any time in Settings.")}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

mountLazyOverlay("sidekick-theme-welcome", SideKickThemeWelcome);

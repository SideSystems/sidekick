import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Code2, GitPullRequest, RefreshCw } from "lucide-react";
import { openExternal } from "@/lib/open";
import { Button } from "@/components/Button";
import { cn } from "@/lib/cn";
import { readPersisted, writePersisted } from "@/lib/persist";
import { t } from "@/i18n";
import { BRAND_ICONS } from "@/features/settings/AboutHero";
import { DotNumber, Fireworks } from "./ThanksWelcome";
import mark from "../../../assets/logo-mark.svg";

const STORAGE_KEY = "open-source-welcome";
const REPO = "SideSystems/sidekick";
export const REPO_URL = `https://github.com/${REPO}`;
/** One dot for each of them, the plus included. */
const USERS = 1000;
const FACTS = [
  { icon: Code2, title: "Open code", text: "Anyone can read it and check what the app does." },
  { icon: GitPullRequest, title: "Build it with us", text: "Report a bug, suggest an idea or send a fix." },
  { icon: RefreshCw, title: "Nothing changes for you", text: "Same app, same settings. Updates keep coming." },
];

const useOpenSource = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));

/** Where it leads when it closes: the rest of the announcements. The preview ends here. */
function next(preview: boolean): void {
  if (!preview) void import("./LatencyTip").then((m) => m.offerLatencyTip());
}

/** Right after the release notes of the update that brought it: thanks for the first 1000 users and the move to open source, once. */
export async function offerOpenSourceWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useOpenSource.setState({ open: true, preview: false });
}

/** Opens it to see how it looks; remembers nothing. */
export function previewOpenSourceWelcome(): void {
  useOpenSource.setState({ open: true, preview: true });
}

function close(visit: boolean): void {
  const { preview } = useOpenSource.getState();
  useOpenSource.setState({ open: false });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (visit) void openExternal(REPO_URL);
  next(preview);
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function GitHubMark({ className }: { className?: string }) {
  return (
    <svg viewBox={BRAND_ICONS.github.viewBox} fill="currentColor" aria-hidden className={className}>
      <path d={BRAND_ICONS.github.path} />
    </svg>
  );
}

/** When the dots leave "1000+" for the new logo and the thanks move up for the open-source news. */
const MORPH_AT = 3800;
/** How small the thanks get once they move up. */
const SHRINK = 0.56;

/**
 * "Over 1000 of you": first the thanks alone in the middle, the number drawn with one dot for each user. Then the dots fly into the
 * new logo while the thanks shrink and move up, and the news that SideKick is open source comes in under them.
 */
export function OpenSourceWelcome() {
  const open = useOpenSource((s) => s.open);
  const [logo, setLogo] = useState(false);
  const [heroHeight, setHeroHeight] = useState(0);
  /** Where the shrunk thanks end up: the top of the room kept for them above the news, which keeps its place while hidden. */
  const [heroTop, setHeroTop] = useState(0);
  const heroRef = useRef<HTMLDivElement>(null);
  const slotRef = useRef<HTMLDivElement>(null);
  const githubRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    const measure = () => {
      setHeroHeight(heroRef.current?.offsetHeight ?? 0);
      setHeroTop(slotRef.current?.offsetTop ?? 0);
    };
    measure();
    window.addEventListener("resize", measure);
    setLogo(reducedMotion());
    const timer = setTimeout(() => setLogo(true), MORPH_AT);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", measure);
      clearTimeout(timer);
    };
  }, [open]);

  // The room for the thanks takes their height, which moves where it starts.
  useEffect(() => setHeroTop(slotRef.current?.offsetTop ?? 0), [heroHeight]);

  // Focus moves to the button once it shows; earlier it would scroll the hidden news into view.
  useEffect(() => {
    if (logo) githubRef.current?.focus({ preventScroll: true });
  }, [logo]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("SideKick is now open source")}
      className={cn(
        "fixed inset-0 z-[190] bg-ink/95 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]",
        logo ? "overflow-y-auto" : "overflow-hidden",
      )}
    >
      {reducedMotion() ? null : <Fireworks />}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0"
        style={{ background: "radial-gradient(ellipse 55% 45% at 50% 30%, var(--color-signal-soft), transparent 75%)" }}
      />
      <div className="relative flex min-h-full w-full flex-col justify-center px-8 py-8 text-center">
        <div
          ref={heroRef}
          className="absolute left-1/2 z-10 flex w-[min(960px,92vw)] origin-top flex-col items-center transition-[top,transform] duration-[1100ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none"
          style={
            logo ? { top: heroTop, transform: `translate(-50%, 0) scale(${SHRINK})` } : { top: "50%", transform: "translate(-50%, -50%)" }
          }
        >
          <div className="relative h-[clamp(180px,42vh,420px)] w-full">
            <DotNumber text="1000+" count={USERS} morph={{ src: mark, at: MORPH_AT }} />
          </div>
          <p
            className={cn(
              "mt-2 text-[0.75rem] font-semibold tracking-[0.28em] text-fog uppercase transition-opacity duration-300",
              logo && "opacity-0",
            )}
          >
            {/* The fade-in holds its opacity, so the fade-out sits on the element around it. */}
            <span className="block motion-safe:animate-[fade-in_700ms_ease-out_2400ms_both]">{t("Every dot is one of you")}</span>
          </p>
          <h2 className="mt-5 font-display text-[3.5rem] leading-tight font-semibold tracking-[-0.02em] text-balance text-paper motion-safe:animate-[fade-in_600ms_ease-out_400ms_both]">
            {t("Over 1000 of you. Thank you.")}
          </h2>
        </div>

        <div ref={slotRef} aria-hidden className="shrink-0" style={{ height: heroHeight * SHRINK + 28 }} />
        <div
          className={cn(
            "mx-auto flex max-w-3xl flex-col items-center transition-[opacity,translate] delay-[1200ms] duration-700 ease-out",
            logo ? "translate-y-0 opacity-100" : "pointer-events-none invisible translate-y-4 opacity-0",
          )}
        >
          <p className="text-[0.6875rem] font-semibold tracking-[0.28em] text-fog uppercase">{t("The new SideKick logo, made of you")}</p>
          <p className="mt-6 flex items-center gap-3 font-display text-[1.75rem] font-semibold tracking-[-0.01em] text-paper">
            <GitHubMark className="size-8" />
            {t("SideKick is now open source")}
          </p>
          <p className="mx-auto mt-3 max-w-[56ch] text-[0.95rem] leading-relaxed text-pretty text-mist">
            {t(
              "SideKick started as a small side project. Today more than a thousand people use it, and as a thank-you all of its code is now public on GitHub, under the GPL-3.0 license.",
            )}
          </p>
          <ul className="mt-8 grid w-[min(760px,92vw)] grid-cols-3 max-md:grid-cols-1 max-md:gap-6">
            {FACTS.map(({ icon: Icon, title, text }, i) => (
              <li key={title} className="relative flex flex-col items-center px-6 text-center">
                {i > 0 ? (
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 w-px bg-gradient-to-b from-transparent via-white/15 to-transparent max-md:hidden"
                  />
                ) : null}
                <span className="relative grid size-11 place-items-center">
                  <span aria-hidden className="absolute inset-0 rounded-full bg-signal/20 blur-lg" />
                  <Icon className="relative size-6 text-signal" strokeWidth={1.75} aria-hidden />
                </span>
                <p className="mt-3 text-[0.9375rem] font-semibold text-paper">{t(title)}</p>
                <p className="mt-1 max-w-[24ch] text-[0.8125rem] leading-snug text-pretty text-mist">{t(text)}</p>
              </li>
            ))}
          </ul>
          <div className="mt-7 flex items-center gap-3">
            <Button variant="ghost" onClick={() => close(false)}>
              {t("Later")}
            </Button>
            <Button ref={githubRef} variant="primary" onClick={() => close(true)} className="gap-2 px-6">
              <GitHubMark className="size-4" />
              {t("Open on GitHub")}
            </Button>
          </div>
          <p className="mt-4 font-mono text-[0.75rem] text-fog">github.com/{REPO}</p>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("open-source-welcome", OpenSourceWelcome);

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { Check, Construction } from "lucide-react";
import { Button } from "@/components/Button";
import { KickMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import { readPersisted, writePersisted } from "@/lib/persist";
import { TwitchAccountRow } from "@/features/auth/PlatformAccounts";
import { t } from "@/i18n";

const STORAGE_KEY = "twitch-welcome";

/** Open, and whether this is only a preview (nothing remembered). */
const useTwitchWelcome = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));

/** Where the dialog leads when it closes: the tip on dragging a channel onto a stream (which goes on to the Doomsday announcement
 * and the Big Picture offer), or its preview. */
function next(preview: boolean): void {
  void import("./MultiDragTip").then((m) => (preview ? m.previewMultiDragTip() : m.offerMultiDragTip()));
}

/** After the release notes of the update that brought Twitch: its announcement, once. Anyone who already saw it goes straight on. */
export async function offerTwitchWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useTwitchWelcome.setState({ open: true, preview: false });
}

/** Opens the announcement to see how it looks; remembers nothing. */
export function previewTwitchWelcome(): void {
  useTwitchWelcome.setState({ open: true, preview: true });
}

function close(): void {
  const { preview } = useTwitchWelcome.getState();
  useTwitchWelcome.setState({ open: false });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  next(preview);
}

const WORKS = [
  "Twitch channels in the app's own player, with the mini player and multistream",
  "Twitch chat with Twitch, 7TV, BTTV and FFZ emotes, replies, user cards, subs and raids",
  "Follows, the live rail and go-live alerts with Kick and Twitch together",
  "Twitch in search, Browse and categories",
];

const NOT_YET = ["Moderation, polls, predictions and channel points", "Clips and live rewind", "Big Picture mode"];

/**
 * "Twitch is here": what the first Twitch integration brings, honestly what it does not do yet, and the Twitch sign-in. Kick
 * green and Twitch purple meet in its header.
 */
export function TwitchWelcome() {
  const open = useTwitchWelcome((s) => s.open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("Twitch is here")}
      onClick={close}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-black/75 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="@container relative flex max-h-[94vh] w-[680px] max-w-[94vw] flex-col overflow-hidden rounded-3xl bg-graphite shadow-[0_40px_140px_-20px_rgb(145_70_255/0.35),0_0_0_1px_rgb(255_255_255/0.06)] motion-safe:animate-[pop-in_420ms_var(--ease-out-quick)]"
      >
        {/* Kick's green from the left, Twitch's purple from the right, the two marks meeting in the middle. */}
        <div className="relative isolate flex h-[clamp(150px,26vh,210px)] shrink-0 items-center justify-center gap-5 overflow-hidden">
          <div
            aria-hidden
            className="absolute inset-0 -z-10"
            style={{
              background:
                "radial-gradient(ellipse 55% 90% at 18% 50%, rgb(83 252 24 / 0.28), transparent 70%), radial-gradient(ellipse 55% 90% at 82% 50%, rgb(145 70 255 / 0.4), transparent 70%)",
            }}
          />
          <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-20 bg-gradient-to-t from-graphite to-transparent" />
          <span className="flex size-20 items-center justify-center rounded-2xl bg-[#53FC18] shadow-[0_10px_40px_-8px_rgb(83_252_24/0.8)] ring-1 ring-white/10 motion-safe:animate-[pop-in_600ms_var(--ease-out-quick)_150ms_both]">
            <KickMark className="h-9 w-auto fill-black" />
          </span>
          <span aria-hidden className="text-3xl font-light text-mist motion-safe:animate-[fade-in_500ms_ease-out_400ms_both]">
            +
          </span>
          <span className="flex size-20 items-center justify-center rounded-2xl bg-[#9146FF] shadow-[0_10px_40px_-8px_rgb(145_70_255/0.8)] ring-1 ring-white/10 motion-safe:animate-[pop-in_600ms_var(--ease-out-quick)_300ms_both]">
            <SocialIcon platform="twitch" className="size-10 text-white" />
          </span>
        </div>

        <div className="flex min-h-0 flex-col gap-5 overflow-y-auto px-6 pb-6 @[600px]:px-9 @[600px]:pb-7">
          <div>
            <p className="text-xs font-bold tracking-[0.3em] text-[#a970ff] uppercase">{t("New in SideKick")}</p>
            <h2 className="mt-1.5 font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-paper">
              {t("Twitch is here")}
            </h2>
            <p className="mt-2 max-w-[60ch] text-[0.875rem] leading-relaxed text-mist">
              {t(
                "Kick and Twitch in one app: the people you follow on either side, side by side. This is the first version of Twitch in SideKick, so it does not do everything it does on Kick yet.",
              )}
            </p>
          </div>
          <div className="grid gap-4 @[600px]:grid-cols-[1.4fr_1fr]">
            <ul className="flex flex-col gap-2">
              {WORKS.map((line) => (
                <li key={line} className="flex items-start gap-2.5 text-[0.8125rem] leading-snug text-paper">
                  <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-signal" />
                  {t(line)}
                </li>
              ))}
            </ul>
            <div className="flex flex-col gap-2 rounded-xl bg-raised/50 p-3 ring-1 ring-white/[0.05]">
              <p className="flex items-center gap-1.5 text-2xs font-semibold tracking-[0.08em] text-fog uppercase">
                <Construction aria-hidden className="size-3.5" />
                {t("Not on Twitch yet")}
              </p>
              <ul className="flex flex-col gap-1.5">
                {NOT_YET.map((line) => (
                  <li key={line} className="text-xs leading-snug text-mist">
                    {t(line)}
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div className="rounded-xl bg-raised/50 p-4 ring-1 ring-white/[0.05]">
            <TwitchAccountRow />
          </div>
          <div className="flex flex-col gap-3 border-t border-seam pt-5 @[600px]:flex-row @[600px]:items-center @[600px]:justify-between">
            <p className="text-xs text-fog">{t("Add a Twitch channel by name, or sign in and your Twitch follows come along.")}</p>
            <Button variant="primary" onClick={close} className="shrink-0 self-end px-6">
              {t("Let's go")}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

import { mountLazyOverlay } from "@/app/lazyOverlays";
mountLazyOverlay("twitch-welcome", TwitchWelcome);

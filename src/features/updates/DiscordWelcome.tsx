import { useEffect } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { z } from "zod";
import { openExternal } from "@/lib/open";
import { Button } from "@/components/Button";
import { barButtonClass } from "@/components/Popover";
import { SocialIcon } from "@/components/SocialIcon";
import { readPersisted, writePersisted } from "@/lib/persist";
import { t } from "@/i18n";

export const DISCORD_URL = "https://discord.gg/S2BajkcC72";

const STORAGE_KEY = "discord-welcome";

const useDiscordWelcome = create<{ open: boolean; preview: boolean }>(() => ({ open: false, preview: false }));

/** Where the invite leads when it closes: the SideKick Wrapped announcement (which goes on to the rest), or its preview. */
function next(preview: boolean): void {
  void import("./WrappedWelcome").then((m) => (preview ? m.previewWrappedWelcome() : m.offerWrappedWelcome()));
}

/** After the release notes of the update that brought it: the invite to the SideKick Discord, once. */
export async function offerDiscordWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  useDiscordWelcome.setState({ open: true, preview: false });
}

/** Opens the invite to see how it looks; remembers nothing. */
export function previewDiscordWelcome(): void {
  useDiscordWelcome.setState({ open: true, preview: true });
}

function close(join: boolean): void {
  const { preview } = useDiscordWelcome.getState();
  useDiscordWelcome.setState({ open: false });
  if (!preview) void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (join) void openExternal(DISCORD_URL);
  next(preview);
}

/** The Discord button in the top bar: opens the invite in the browser. */
export function DiscordButton() {
  return (
    <button type="button" onClick={() => void openExternal(DISCORD_URL)} className={barButtonClass(false)} title={t("SideKick on Discord")}>
      <SocialIcon platform="discord" className="size-[17px]" />
    </button>
  );
}

/** "SideKick has a Discord": the invite to the community server, in Discord's blurple. */
export function DiscordWelcome() {
  const open = useDiscordWelcome((s) => s.open);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("SideKick has a Discord")}
      onClick={() => close(false)}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-black/75 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative flex w-[520px] max-w-[94vw] flex-col overflow-hidden rounded-3xl bg-graphite shadow-[0_40px_140px_-20px_rgb(88_101_242/0.45),0_0_0_1px_rgb(255_255_255/0.06)] motion-safe:animate-[pop-in_420ms_var(--ease-out-quick)]"
      >
        <div className="relative isolate flex h-[180px] shrink-0 items-center justify-center overflow-hidden">
          <div
            aria-hidden
            className="absolute inset-0 -z-10"
            style={{ background: "radial-gradient(ellipse 60% 90% at 50% 50%, rgb(88 101 242 / 0.45), transparent 70%)" }}
          />
          <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-20 bg-gradient-to-t from-graphite to-transparent" />
          <span className="flex size-24 items-center justify-center rounded-3xl bg-[#5865F2] shadow-[0_10px_40px_-8px_rgb(88_101_242/0.9)] ring-1 ring-white/10 motion-safe:animate-[pop-in_600ms_var(--ease-out-quick)_150ms_both]">
            <SocialIcon platform="discord" className="size-12 text-white" />
          </span>
        </div>

        <div className="flex flex-col gap-5 px-7 pb-7">
          <div>
            <p className="text-xs font-bold tracking-[0.3em] text-[#8f98ff] uppercase">{t("New in SideKick")}</p>
            <h2 className="mt-1.5 font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-paper">
              {t("SideKick has a Discord")}
            </h2>
            <p className="mt-2 text-[0.875rem] leading-relaxed text-mist">
              {t(
                "Report bugs, suggest what to build next, get news about updates first and talk to other people who use SideKick. The Discord button in the top bar takes you there any time.",
              )}
            </p>
          </div>
          <div className="flex items-center justify-end gap-3 border-t border-seam pt-5">
            <Button variant="ghost" onClick={() => close(false)}>
              {t("Later")}
            </Button>
            <Button
              variant="primary"
              autoFocus
              onClick={() => close(true)}
              className="bg-[#5865F2] px-6 text-white shadow-[inset_0_-3px_0_#3c45a5] hover:bg-[#4752c4] active:shadow-[inset_0_-1px_0_#3c45a5]"
            >
              {t("Join the server")}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

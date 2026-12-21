import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";
import { Button } from "@/components/Button";
import { useActs } from "@/features/wizard/useActs";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import {
  PASTE_ACTS,
  PASTE_STEP,
  PICKER_ACTS,
  PICKER_STEP,
  PasteDemo,
  SIDECHAT_ACTS,
  SIDECHAT_STEP,
  SideChatDemo,
  SidePickerDemo,
  type Acts,
} from "./guideDemos";

/** A how-to guide: its demo (driven by its acts) and the three steps under it, the one the demo is on lit. */
interface Guide<A extends string> {
  title: string;
  text: string;
  steps: [string, string, string];
  acts: Acts<A>;
  final: A;
  stepOf: Record<A, number>;
  demo(act: A): ReactNode;
}

const guide = <A extends string>(g: Guide<A>) => g as unknown as Guide<string>;

/** The guides in Settings, Tips (alongside the update tips), by id. English here, Czech in i18n. */
export const GUIDES = {
  sidechat: guide({
    title: "SideChat: your chat on top of the game",
    text: "Like Chatterino, only better and made for Kick: your channel's chat in a small window that stays on top of your game or OBS.",
    steps: ["Open your account menu (your picture, bottom left)", "Pick SideChat", "The chat window stays on top while you play"],
    acts: SIDECHAT_ACTS,
    final: "chat",
    stepOf: SIDECHAT_STEP,
    demo: (act) => <SideChatDemo act={act} />,
  }),
  paste: guide({
    title: "Paste a picture into chat",
    text: "Copy a picture or a screenshot and press Ctrl+V in the chat box. SideKick puts it on ctrlv.cz and its link waits in the box until you send it.",
    steps: ["Copy a picture or a screenshot", "Press Ctrl+V in the chat box", "Press Enter: chat sees the picture"],
    acts: PASTE_ACTS,
    final: "posted",
    stepOf: PASTE_STEP,
    demo: (act) => <PasteDemo act={act} />,
  }),
  sidepicker: guide({
    title: "SidePicker: your pictures and GIFs",
    text: "Keep the pictures and GIFs you send often. Save one under the chat box's picture preview, then pick it again with one click.",
    steps: ["Click the pictures button in the chat box", "Pick a saved picture or GIF", "Its link is in the box: press Enter"],
    acts: PICKER_ACTS,
    final: "posted",
    stepOf: PICKER_STEP,
    demo: (act) => <SidePickerDemo act={act} />,
  }),
};
export type GuideId = keyof typeof GUIDES;

const useGuide = create<{ id: GuideId | null }>(() => ({ id: null }));

export function playGuide(id: GuideId): void {
  useGuide.setState({ id });
}

function close(): void {
  useGuide.setState({ id: null });
}

/** The guide being played, as a dialog like the update tips; nothing while none is. Mounted once in the shell. */
export function GuideDialog() {
  const id = useGuide((s) => s.id);
  useEffect(() => {
    if (!id) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id]);
  if (!id) return null;
  // Keyed by the guide, so its act table starts from the beginning.
  return createPortal(<GuideBody key={id} guide={GUIDES[id]} />, document.body);
}

function GuideBody({ guide }: { guide: Guide<string> }) {
  const act = useActs(guide.acts, true, guide.final);
  const step = guide.stepOf[act] ?? 0;
  return (
    <div
      role="dialog"
      aria-modal="true"
      data-escape-layer
      aria-label={t(guide.title)}
      onClick={close}
      className="fixed inset-0 z-[190] flex items-center justify-center bg-black/75 backdrop-blur-md motion-safe:animate-[fade-in_300ms_ease-out]"
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="@container relative flex max-h-[94vh] w-[640px] max-w-[94vw] flex-col gap-5 overflow-y-auto rounded-3xl bg-graphite p-6 shadow-[0_40px_140px_-20px_color-mix(in_srgb,var(--color-signal)_25%,transparent),0_0_0_1px_rgb(255_255_255/0.06)] motion-safe:animate-[pop-in_420ms_var(--ease-out-quick)] @[560px]:p-8"
      >
        <div>
          <p className="text-xs font-bold tracking-[0.3em] text-signal uppercase">{t("How to")}</p>
          <h2 className="mt-1.5 font-display text-[1.75rem] leading-tight font-semibold tracking-[-0.02em] text-paper">{t(guide.title)}</h2>
          <p className="mt-2 max-w-[58ch] text-[0.875rem] leading-relaxed text-mist">{t(guide.text)}</p>
        </div>
        {guide.demo(act)}
        <ol className="grid gap-2 @[560px]:grid-cols-3">
          {guide.steps.map((line, i) => (
            <li
              key={line}
              className={cn(
                "flex items-start gap-2.5 rounded-xl px-3 py-2.5 text-[0.8125rem] leading-snug ring-1 transition-[background-color,color,box-shadow] duration-300",
                i === step ? "bg-signal-soft text-paper ring-signal/40" : "bg-raised/40 text-mist ring-white/[0.04]",
              )}
            >
              <span
                className={cn(
                  "grid size-5 shrink-0 place-items-center rounded-full text-[0.6875rem] font-bold transition-colors duration-300",
                  i === step ? "bg-signal text-signal-ink" : "bg-raised text-fog",
                )}
              >
                {i + 1}
              </span>
              {t(line)}
            </li>
          ))}
        </ol>
        <div className="flex justify-end border-t border-seam pt-5">
          <Button variant="primary" onClick={close} className="shrink-0 px-6">
            {t("Got it")}
          </Button>
        </div>
      </div>
    </div>
  );
}

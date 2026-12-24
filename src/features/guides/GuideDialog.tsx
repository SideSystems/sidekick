import type { ReactNode } from "react";
import { create } from "zustand";
import { TipDialog } from "@/features/wizard/TipDialog";
import { useActs } from "@/features/wizard/useActs";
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
    text: "Copy a picture or a screenshot and press Ctrl+V in the chat box. SideKick uploads it and its link waits in the box until you send it.",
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
  // Keyed by the guide, so its act table starts from the beginning.
  return id && <GuideBody key={id} guide={GUIDES[id]} />;
}

function GuideBody({ guide }: { guide: Guide<string> }) {
  const act = useActs(guide.acts, true, guide.final);
  return (
    <TipDialog eyebrow="How to" title={guide.title} text={guide.text} steps={guide.steps} step={guide.stepOf[act] ?? 0} onClose={close}>
      {guide.demo(act)}
    </TipDialog>
  );
}

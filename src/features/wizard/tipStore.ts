import { create } from "zustand";
import { z } from "zod";
import { readPersisted, writePersisted } from "@/lib/persist";

export interface Tip {
  /** Whether it shows, for its component. */
  useOpen(): boolean;
  isOpen(): boolean;
  /** Shows it if it was never seen; otherwise goes on to what follows it. */
  offer(): Promise<void>;
  /** Opens it to see how it looks; remembers nothing. */
  preview(): void;
  /** Plays it on its own, from Settings; remembers nothing and leads to nothing after it. */
  play(): void;
  close(): void;
  /** Closes it for the page it leads to: nothing comes after it now, the other announcements wait for the next update. */
  leave(): void;
}

/** When a one-time tip shows, and what comes after it. */
export function createTip({
  key,
  next,
  available = () => true,
}: {
  /** Under which it is remembered as seen. */
  key: string;
  /** Where the tip leads when it closes or has nothing to show: the next announcement, or its preview. */
  next(preview: boolean): void;
  /** False where the tip makes no sense: it is passed over. Playing it from Settings still works. */
  available?(): boolean;
}): Tip {
  const useTip = create<{ open: boolean; preview: boolean; alone: boolean }>(() => ({ open: false, preview: false, alone: false }));
  const hide = () => {
    const { preview } = useTip.getState();
    useTip.setState({ open: false });
    if (!preview) void writePersisted(key, true).catch(() => undefined);
  };
  return {
    useOpen: () => useTip((s) => s.open),
    isOpen: () => useTip.getState().open,
    async offer() {
      if (!available()) return next(false);
      const seen = await readPersisted(key, z.literal(true)).catch(() => true as const);
      if (seen) return next(false);
      useTip.setState({ open: true, preview: false, alone: false });
    },
    preview() {
      if (!available()) return next(true);
      useTip.setState({ open: true, preview: true, alone: false });
    },
    play() {
      useTip.setState({ open: true, preview: true, alone: true });
    },
    close() {
      const { preview, alone } = useTip.getState();
      hide();
      if (!alone) next(preview);
    },
    leave: hide,
  };
}

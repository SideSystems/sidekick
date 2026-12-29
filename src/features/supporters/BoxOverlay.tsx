import type { ReactElement } from "react";
import { create } from "zustand";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { useSession } from "@/features/auth/session";
import { BoxOpening } from "./BoxOpening";
import { ownPreview, useMySupport } from "./mySupport";

const useOpening = create<{ open: boolean }>(() => ({ open: false }));
const close = () => useOpening.setState({ open: false });

/** Opens the daily boxes over the window, from wherever they were asked for. */
export function openBoxes(): void {
  useOpening.setState({ open: true });
}

function BoxOverlay(): ReactElement | null {
  const open = useOpening((s) => s.open);
  return open ? <Boxes /> : null;
}

function Boxes(): ReactElement | null {
  const user = useSession((s) => s.user);
  const { data: me } = useMySupport();
  if (!me || !user) return null;
  return <BoxOpening me={me} preview={ownPreview(me)} name={user.name} avatarUrl={user.avatarUrl ?? null} onClose={close} />;
}

mountLazyOverlay("daily-boxes", BoxOverlay);

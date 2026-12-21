import { create } from "zustand";

type Kind = "poll" | "prediction";

/**
 * Which poll / prediction the viewer folded away, by a key that is the same for the
 * whole life of one (a new one opens unfolded). Kept for the session only.
 */
export const useBannerCollapse = create<Record<Kind, string | null>>(() => ({ poll: null, prediction: null }));

export function setBannerCollapsed(kind: Kind, key: string | null): void {
  useBannerCollapse.setState({ [kind]: key });
}

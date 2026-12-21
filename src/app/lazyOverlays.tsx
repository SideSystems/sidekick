import type { ComponentType } from "react";
import { create } from "zustand";

const useLazyOverlays = create<{ items: ReadonlyArray<{ id: string; Component: ComponentType }> }>(() => ({ items: [] }));

/**
 * Registers an announcement/tip overlay component when its lazily-imported module first loads,
 * keeping one-time welcomes and tips (and their CSS/assets) completely out of the initial boot bundle.
 */
export function mountLazyOverlay(id: string, Component: ComponentType): void {
  useLazyOverlays.setState((s) => (s.items.some((i) => i.id === id) ? s : { items: [...s.items, { id, Component }] }));
}

export function LazyOverlayHost() {
  const items = useLazyOverlays((s) => s.items);
  return (
    <>
      {items.map(({ id, Component }) => (
        <Component key={id} />
      ))}
    </>
  );
}

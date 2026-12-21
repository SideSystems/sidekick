import { useEffect, useState, type RefObject } from "react";

const listeners = new WeakMap<Element, (inView: boolean) => void>();
let observer: IntersectionObserver | null = null;

/** One observer for every emote of the document: thousands of chat emotes would otherwise mean thousands of observers. */
function sharedObserver(): IntersectionObserver {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting);
  });
  return observer;
}

/**
 * Whether the element shows on screen: inside the viewport and not clipped away by a scrolling ancestor (the chat log), nor
 * in a hidden panel. `initial` until the first answer.
 */
export function useInView(ref: RefObject<Element | null>, initial = true): boolean {
  // Without an observer (tests, old engines) everything counts as in view.
  const [inView, setInView] = useState(() => (typeof IntersectionObserver === "undefined" ? true : initial));
  useEffect(() => {
    const element = ref.current;
    if (!element || typeof IntersectionObserver === "undefined") return;
    const shared = sharedObserver();
    listeners.set(element, setInView);
    shared.observe(element);
    return () => {
      shared.unobserve(element);
      listeners.delete(element);
    };
  }, [ref]);
  return inView;
}

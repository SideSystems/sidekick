/** Whether a key pressed on `target` is text for it: a field, a list or an editable box. Big Picture has its own rule (sliders are not fields there). */
export function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
}

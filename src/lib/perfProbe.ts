/**
 * What keeps the page repainting. On Linux every WebKit repaint makes GTK3 re-composite the window on the CPU, so a single
 * never-ending animation costs the whole window at the display's refresh rate. In the WebKit inspector console:
 * `__sidekickPerf()`.
 */

interface AnimationLike {
  playState: string;
  animationName?: string;
  effect: { getTiming(): { iterations?: number }; target?: { tagName: string; classList: ArrayLike<string> } | null } | null;
}

/** One `"<tag>.<first class>: <animation name>"` per running animation whose iterations never end. */
export function runningInfiniteAnimations(doc: Pick<Document, "getAnimations">): string[] {
  const out: string[] = [];
  for (const a of doc.getAnimations() as unknown as AnimationLike[]) {
    if (a.playState !== "running" || a.effect?.getTiming().iterations !== Infinity) continue;
    const target = a.effect.target;
    const tag = target ? target.tagName.toLowerCase() : "?";
    const cls = target?.classList[0];
    out.push(`${cls ? `${tag}.${cls}` : tag}: ${a.animationName ?? "animation"}`);
  }
  return out;
}

declare global {
  interface Window {
    __sidekickPerf?: () => { infiniteAnimations: string[] };
  }
}

export function installPerfProbe(win: Window): void {
  win.__sidekickPerf = () => ({ infiniteAnimations: runningInfiniteAnimations(win.document) });
}

interface NodeLike {
  tagName?: string;
  classList?: ArrayLike<string>;
  parentElement?: NodeLike | null;
}

function describeNode(node: NodeLike | null | undefined): string {
  const el = node?.tagName ? node : node?.parentElement;
  if (!el?.tagName) return "?";
  const cls = el.classList?.[0];
  return cls ? `${el.tagName.toLowerCase()}.${cls}` : el.tagName.toLowerCase();
}

/**
 * Every `everyMs`, logs what makes the page repaint: animation-frame callbacks, DOM changes (with the busiest elements)
 * and never-ending animations, each per second. Turned on with `SIDEKICK_PERF_LOG=1` (see `perf_log_enabled`).
 */
export function startPerfLog(win: Window, log: (line: string) => void, everyMs = 5000): void {
  let frames = 0;
  const raf = win.requestAnimationFrame.bind(win);
  win.requestAnimationFrame = (cb) =>
    raf((t) => {
      frames++;
      cb(t);
    });
  const changes = new Map<string, number>();
  let total = 0;
  const Observer = (win as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver;
  new Observer((records: MutationRecord[]) => {
    for (const r of records) {
      const key = describeNode(r.target as unknown as NodeLike);
      changes.set(key, (changes.get(key) ?? 0) + 1);
      total++;
    }
  }).observe(win.document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  const perSecond = (n: number) => Math.round((n * 1000) / everyMs);
  setInterval(() => {
    const top = [...changes].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const animations = runningInfiniteAnimations(win.document);
    log(
      `perf: rAF ${perSecond(frames)}/s, DOM changes ${perSecond(total)}/s` +
        (top.length ? ` (${top.map(([k, n]) => `${k} ${perSecond(n)}`).join(", ")})` : "") +
        `, infinite animations: ${animations.length ? animations.join("; ") : "none"}`,
    );
    frames = 0;
    total = 0;
    changes.clear();
  }, everyMs);
}

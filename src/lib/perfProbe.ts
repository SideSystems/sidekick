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
 * How long the page was stuck: a timer that should come every `everyMs` comes late while a script or a layout blocks it.
 * (The browsers' own long-task report does not exist in WebKit.)
 */
export class StallMeter {
  private last: number | null = null;
  private worst = 0;

  constructor(private readonly everyMs: number) {}

  /** `hidden`: the system slows a hidden window's timers down, which is not a stall. */
  tick(now: number, hidden: boolean): void {
    if (this.last !== null && !hidden) this.worst = Math.max(this.worst, now - this.last - this.everyMs);
    this.last = hidden ? null : now;
  }

  /** The longest stall in ms since the last call. */
  take(): number {
    const worst = Math.round(this.worst);
    this.worst = 0;
    return worst;
  }
}

/** The frames each playing `<video>` dropped since the last call. A video that mpv plays logs its own numbers. */
export class VideoFrames {
  private readonly seen = new WeakMap<HTMLVideoElement, { total: number; dropped: number }>();

  take(videos: Iterable<HTMLVideoElement>): string[] {
    const out: string[] = [];
    for (const video of videos) {
      if (video.paused) continue;
      const { totalVideoFrames: total, droppedVideoFrames: dropped } = video.getVideoPlaybackQuality();
      const before = this.seen.get(video);
      // Fewer frames than before: a new source, counted from zero.
      const from = before && before.total <= total && before.dropped <= dropped ? before : { total: 0, dropped: 0 };
      this.seen.set(video, { total, dropped });
      out.push(`${video.videoWidth}x${video.videoHeight} dropped ${dropped - from.dropped} of ${total - from.total}`);
    }
    return out;
  }
}

const STALL_TICK_MS = 200;

/**
 * Every `everyMs`, logs what makes the page repaint: animation-frame callbacks, DOM changes (with the busiest elements)
 * and never-ending animations, each per second; and what the user sees of it: the longest stall and dropped video frames.
 * Turned on with detailed logging or `SIDEKICK_PERF_LOG=1` (see `perf_log_enabled`).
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
  const stalls = new StallMeter(STALL_TICK_MS);
  setInterval(() => stalls.tick(performance.now(), win.document.hidden), STALL_TICK_MS);
  const videoFrames = new VideoFrames();
  const perSecond = (n: number) => Math.round((n * 1000) / everyMs);
  setInterval(() => {
    const top = [...changes].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const animations = runningInfiniteAnimations(win.document);
    const videos = videoFrames.take(win.document.querySelectorAll("video"));
    log(
      `perf: rAF ${perSecond(frames)}/s, DOM changes ${perSecond(total)}/s` +
        (top.length ? ` (${top.map(([k, n]) => `${k} ${perSecond(n)}`).join(", ")})` : "") +
        `, infinite animations: ${animations.length ? animations.join("; ") : "none"}` +
        `, longest stall ${stalls.take()} ms, videos: ${videos.length ? videos.join("; ") : "none"}`,
    );
    frames = 0;
    total = 0;
    changes.clear();
  }, everyMs);
}

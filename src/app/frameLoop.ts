/**
 * Drives an animated background: calls `frame` at the wanted rate, not faster than it is worth, slower or faster as the window
 * loses or gains the focus, and not at all while it is hidden.
 */
export class FrameLoop {
  private raf = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private last = 0;
  private wanted: number;
  private started = false;
  private stopped = false;

  /** `frame` moves on by `dt` seconds (0.1 at most) and draws; `frameMs` is the wanted frame time. */
  constructor(
    private readonly frame: (dt: number) => void,
    private readonly frameMs: (focused: boolean) => number,
  ) {
    this.wanted = frameMs(document.hasFocus());
  }

  /** Does nothing once it runs, or after `stop()`. */
  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    window.addEventListener("focus", this.onFocusChange);
    window.addEventListener("blur", this.onFocusChange);
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    this.last = performance.now();
    this.schedule(0);
  }

  /** For good. */
  stop(): void {
    this.stopped = true;
    this.cancelScheduled();
    window.removeEventListener("focus", this.onFocusChange);
    window.removeEventListener("blur", this.onFocusChange);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
  }

  private onFocusChange = () => {
    this.wanted = this.frameMs(document.hasFocus());
  };

  private onVisibilityChange = () => {
    if (this.stopped) return;
    if (document.hidden) {
      this.cancelScheduled();
    } else {
      this.last = performance.now();
      this.schedule(0);
    }
  };

  private cancelScheduled(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private schedule(waitMs: number): void {
    if (this.stopped || document.hidden) return;
    this.cancelScheduled();
    if (waitMs > 4) {
      this.timer = setTimeout(() => {
        this.timer = null;
        if (!this.stopped && !document.hidden) this.raf = requestAnimationFrame(this.loop);
      }, waitMs);
    } else {
      this.raf = requestAnimationFrame(this.loop);
    }
  }

  private loop = (now: number) => {
    this.raf = 0;
    if (this.stopped || document.hidden) return;
    // 2 ms of slack, or a display running at just the wanted rate would lose every other frame.
    const elapsed = now - this.last;
    if (elapsed < this.wanted - 2) {
      this.schedule(this.wanted - elapsed - 2);
      return;
    }
    this.last = now;
    this.frame(Math.min(0.1, elapsed / 1000));
    this.schedule(Math.max(0, this.wanted - 4));
  };
}

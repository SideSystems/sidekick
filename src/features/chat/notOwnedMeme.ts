import { kickEmoteUrl } from "@/kick/unofficial/kickEmotes";
import catLaughUrl from "../../../assets/sounds/cat_laugh.mp3?url";

/** Kick's answer to a message that carries a collectible the sender does not own. */
export const COLLECTIBLE_NOT_OWNED = "COLLECTIBLE_NOT_OWNED_ERROR";

/** The GAGAGAGA emote that rains down. */
const MEME_EMOTE_ID = 5747876;
const COUNT = 28;
const DURATION_MS = 4_200;
const FADE_MS = 400;
/** The emotes drop in over this long, each from a random spot (some thrown up from the bottom corners). */
const SPAWN_MS = 1_300;
const VOLUME = 0.35;
const GRAVITY = 0.0017;
const BOUNCE = 0.82;

let running = false;

/** Whether Kick refused a message because it had a collectible in it that the sender lacks. */
export function isCollectibleRefusal(detail: string | null | undefined): boolean {
  return Boolean(detail?.includes(COLLECTIBLE_NOT_OWNED));
}

interface Piece {
  img: HTMLImageElement;
  size: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  spin: number;
  /** Milliseconds after the start at which it appears. */
  at: number;
}

/**
 * The joke for pasting a collectible you do not own: GAGAGAGA emotes tumble over the whole window, bounce off the floor and
 * the sides, and a cat laughs. Nothing in it takes a click, and a second call while it runs does nothing.
 */
export function playNotOwnedMeme(): void {
  if (running) return;
  running = true;

  const sound = new Audio(catLaughUrl);
  sound.volume = VOLUME;
  void sound.play().catch(() => undefined);

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;z-index:2147483000;pointer-events:none;overflow:hidden";
  document.body.append(layer);

  const finish = () => {
    layer.remove();
    running = false;
  };
  // With reduced motion the sound is the whole joke.
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    window.setTimeout(finish, 0);
    return;
  }

  const width = window.innerWidth;
  const height = window.innerHeight;
  const pieces: Piece[] = Array.from({ length: COUNT }, (_, i) => {
    const size = 44 + Math.random() * 60;
    const img = document.createElement("img");
    img.src = kickEmoteUrl(MEME_EMOTE_ID);
    img.draggable = false;
    img.style.cssText = `position:absolute;left:0;top:0;width:${size}px;height:${size}px;object-fit:contain;visibility:hidden;will-change:transform`;
    layer.append(img);
    const thrown = i % 4 === 0;
    const fromLeft = Math.random() < 0.5;
    return {
      img,
      size,
      x: thrown ? (fromLeft ? 0 : width - size) : Math.random() * (width - size),
      y: thrown ? height - size : -size,
      vx: thrown ? (fromLeft ? 1 : -1) * (0.4 + Math.random() * 0.7) : (Math.random() - 0.5) * 0.7,
      vy: thrown ? -(1.1 + Math.random() * 0.9) : Math.random() * 0.2,
      rot: Math.random() * 360,
      spin: (Math.random() - 0.5) * 0.5,
      at: (i / COUNT) * SPAWN_MS,
    };
  });

  const started = performance.now();
  let last = started;
  const step = (now: number) => {
    const elapsed = now - started;
    const dt = Math.min(32, now - last);
    last = now;
    for (const p of pieces) {
      if (elapsed < p.at) continue;
      p.vy += GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.spin * dt;
      if (p.x < 0 || p.x > width - p.size) {
        p.x = p.x < 0 ? 0 : width - p.size;
        p.vx = -p.vx * 0.9;
        p.spin = -p.spin;
      }
      if (p.y > height - p.size) {
        p.y = height - p.size;
        // Each hit throws it up again, a little lower, and a kick sideways keeps the floor busy.
        p.vy = -Math.abs(p.vy) * BOUNCE;
        p.vx += (Math.random() - 0.5) * 0.25;
        p.spin += (Math.random() - 0.5) * 0.2;
      }
      p.img.style.visibility = "visible";
      p.img.style.transform = `translate(${p.x}px, ${p.y}px) rotate(${p.rot}deg)`;
    }
    layer.style.opacity = String(Math.min(1, (DURATION_MS - elapsed) / FADE_MS));
    if (elapsed < DURATION_MS) requestAnimationFrame(step);
    else finish();
  };
  requestAnimationFrame(step);
}

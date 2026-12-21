import type { KeyboardEvent } from "react";
import { bigPictureActive } from "./bigPicture";

let held = 0;

/**
 * How far an arrow key winds the time. A tap is the usual step; the longer the key is held, the bigger the steps get, so a long
 * recording can be crossed without pressing a hundred times. Outside Big Picture it is always the usual step.
 */
export function seekSeconds(event: { repeat: boolean }, base: number): number {
  if (!bigPictureActive()) return base;
  held = event.repeat ? held + 1 : 0;
  if (held < 4) return base;
  if (held < 12) return base * 3;
  if (held < 24) return base * 6;
  return base * 12;
}

const TIMELINE = "[data-player-timeline]";
const TOP = "[data-player-top] a, [data-player-top] button";
const BUTTONS = "[data-player-controls] button";

/**
 * Up and Down inside a player in Big Picture, the way a TV app does it. From the picture, Up reaches the timeline, and the next Up
 * the top of the screen (who is streaming, their channel). Down goes back: top → timeline → buttons → picture.
 * Returns true when it moved the focus, so the caller leaves the key alone.
 */
export function playerVerticalNav(event: KeyboardEvent, container: HTMLElement | null): boolean {
  if (!container || !bigPictureActive() || event.defaultPrevented) return false;
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return false;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  const up = event.key === "ArrowUp";
  const timeline = container.querySelector<HTMLElement>(TIMELINE);
  // The top bar is entered at the channel (its own mark), not at the back arrow before it.
  const top = container.querySelector<HTMLElement>("[data-player-top-land]") ?? container.querySelector<HTMLElement>(TOP);
  const buttons = container.querySelector<HTMLElement>(BUTTONS);

  let next: HTMLElement | null | undefined;
  if (target === container) next = up ? (timeline ?? buttons ?? top) : (buttons ?? timeline);
  else if (target.closest("[data-player-top]")) next = up ? undefined : (timeline ?? buttons ?? container);
  else if (target.closest(TIMELINE)) next = up ? top : (buttons ?? container);
  else if (target.closest("[data-player-controls]")) next = up ? (timeline ?? top) : container;
  else return false;

  // Nothing further in that direction: the key still belongs to the player, it does not wander off to the page.
  event.preventDefault();
  next?.focus();
  return true;
}

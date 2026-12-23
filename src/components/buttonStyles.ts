/**
 * The look of SideKick's buttons: keycaps, like the Ctrl and K keys in the search bar. A raised face with a darker bottom edge that
 * sits a few pixels under it; pressed, the button sinks onto that edge. Use these (or <Button>, which does) for every standalone
 * action button instead of inventing a new look. Segmented controls, tabs, chips and bare icon buttons are a different kind and
 * stay flat.
 *
 *  - KEY_NEUTRAL: the default, a dark keycap.
 *  - KEY_PRIMARY: the one main action on a screen, a green keycap.
 *  - KEY_ON: a neutral keycap that is switched on (a followed channel, an active toggle), edged in green.
 *  - KEY_GHOST: no face until hovered, for the quiet actions next to keycaps.
 *
 * Add a size, a radius and `inline-flex items-center justify-center` yourself; KEY_BASE has the motion.
 */

/** The press: the button sinks 2px and its edge gets thinner. Needs one of the variants below for the edge. `keycap` is for themes (index.css). */
export const KEY_BASE =
  "keycap transition-[background-color,color,box-shadow,translate] duration-150 ease-out-quick active:translate-y-0.5 disabled:pointer-events-none disabled:translate-y-0";

export const KEY_NEUTRAL =
  "bg-raised text-paper shadow-[inset_0_0_0_1px_var(--color-seam-strong),inset_0_-3px_0_var(--color-seam-strong)] hover:bg-hover active:shadow-[inset_0_0_0_1px_var(--color-seam-strong),inset_0_-1px_0_var(--color-seam-strong)] disabled:text-fog disabled:shadow-[inset_0_0_0_1px_var(--color-seam)]";

export const KEY_PRIMARY =
  "bg-signal text-signal-ink font-semibold shadow-[inset_0_-3px_0_var(--color-signal-dim)] hover:bg-signal-hover active:shadow-[inset_0_-1px_0_var(--color-signal-dim)] disabled:bg-seam-strong disabled:text-fog disabled:shadow-none";

export const KEY_ON =
  "bg-raised text-paper shadow-[inset_0_0_0_1px_var(--color-signal-line),inset_0_-3px_0_color-mix(in_srgb,var(--color-signal)_22%,transparent)] hover:bg-hover active:shadow-[inset_0_0_0_1px_var(--color-signal-line),inset_0_-1px_0_color-mix(in_srgb,var(--color-signal)_22%,transparent)]";

export const KEY_GHOST =
  "text-fog hover:bg-raised hover:text-paper hover:shadow-[inset_0_0_0_1px_var(--color-seam-strong),inset_0_-3px_0_var(--color-seam-strong)] active:shadow-[inset_0_0_0_1px_var(--color-seam-strong),inset_0_-1px_0_var(--color-seam-strong)] disabled:text-fog";

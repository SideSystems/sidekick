/**
 * The look of one Wrapped edition. Every edition (each month, and the big one at the year's end) gets its own: the slides read
 * their colours from here, so a new edition is a new entry, not new slides.
 */
export type SlideId = "intro" | "collection" | "quiz" | "oldest" | "subs" | "months" | "emotes" | "type" | "summary";

export interface Edition {
  id: string;
  slides: Record<SlideId, { bg: string; ink: string }>;
  /** Shapes and highlights, in the order the intro's curtains sweep. */
  accents: { lime: string; pink: string; blue: string; orange: string; yellow: string; purple: string; teal: string };
  /** The summary card's colour for each filter. */
  card: Record<"all" | "kick" | "twitch", { bg: string; ink: string }>;
}

export const EDITION_2026: Edition = {
  id: "2026",
  slides: {
    intro: { bg: "#121212", ink: "#f4f4f0" },
    collection: { bg: "#c3f53c", ink: "#141414" },
    quiz: { bg: "#ff4fb6", ink: "#2b0820" },
    oldest: { bg: "#3d4bff", ink: "#ffffff" },
    subs: { bg: "#ff6b1a", ink: "#1f0a00" },
    months: { bg: "#ffe14d", ink: "#1a1600" },
    emotes: { bg: "#7b2cff", ink: "#ffffff" },
    type: { bg: "#00d1b2", ink: "#04201b" },
    summary: { bg: "#121212", ink: "#f4f4f0" },
  },
  accents: {
    lime: "#c3f53c",
    pink: "#ff4fb6",
    blue: "#3d4bff",
    orange: "#ff6b1a",
    yellow: "#ffe14d",
    purple: "#7b2cff",
    teal: "#00d1b2",
  },
  card: {
    all: { bg: "#ff4fb6", ink: "#2b0820" },
    kick: { bg: "#53fc18", ink: "#07150a" },
    twitch: { bg: "#9146ff", ink: "#ffffff" },
  },
};

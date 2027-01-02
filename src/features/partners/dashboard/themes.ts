import type { ChannelLook } from "../layout/schema";

/** A name in English, for `t()`. The first one puts everything back. */
export const THEMES: readonly { name: string; look: ChannelLook }[] = [
  { name: "SideKick", look: {} },
  {
    name: "Midnight",
    look: {
      theme: { bgType: "color", bg: "#141c33", accent: "#7fb2ff" },
      page: { bgType: "gradient", bg: "#0a1022", bg2: "#1d2b55" },
      chat: { bgType: "color", bg: "#0d1428", opacity: 80 },
    },
  },
  {
    name: "Sunset",
    look: {
      theme: { bgType: "color", bg: "#2a1020", opacity: 72, accent: "#ffb066" },
      page: { bgType: "gradient", bg: "#4a1838", bg2: "#b04f2c" },
      chat: { bgType: "color", bg: "#2a1020", opacity: 72 },
    },
  },
  {
    name: "Paper",
    look: {
      theme: { bgType: "color", bg: "#f4f1ea", button: "#e2dccf", accent: "#b3401f" },
      page: { bgType: "color", bg: "#d9d2c3" },
      chat: { bgType: "color", bg: "#f4f1ea" },
    },
  },
  {
    name: "Neon",
    look: {
      theme: { bgType: "color", bg: "#140a24", button: "#3a1a66", accent: "#ff4fd8" },
      page: { bgType: "gradient", bg: "#0a0614", bg2: "#3a0f4f" },
      chat: { bgType: "color", bg: "#140a24", opacity: 80 },
    },
  },
  {
    name: "Ice",
    look: {
      theme: { bgType: "color", bg: "#0f2a33", accent: "#6fe3ff", radius: 4 },
      page: { bgType: "gradient", bg: "#0b1d24", bg2: "#2b6b7d" },
      chat: { bgType: "color", bg: "#0f2a33", opacity: 85 },
    },
  },
];

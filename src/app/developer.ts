/** Shown in Settings → About. Edit this to change who the app credits and where people can find them. */
export const DEVELOPER = {
  name: "AnakUn",
  /** Stays in English whatever the language is: the line sounds wrong translated. */
  tagline: "Made by a viewer who wanted a better way to watch Kick.",
  /** The GitHub profile picture. */
  avatarUrl: "https://github.com/AnakUn69.png",
  links: [
    { label: "Kick", url: "https://kick.com/anakun", icon: "kick" },
    { label: "GitHub", url: "https://github.com/AnakUn69", icon: "github" },
  ],
} as const satisfies {
  name: string;
  tagline: string;
  avatarUrl: string;
  links: ReadonlyArray<{ label: string; url: string; icon: "kick" | "github" }>;
};

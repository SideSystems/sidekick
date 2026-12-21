import { createContext, useContext } from "react";
import { useSettings } from "@/features/settings/settings";

/** How a chat shows linked pictures and page titles when it brings its own choice (SideChat); null means the app-wide settings. */
export interface ChatLinkPrefs {
  images: "show" | "blur" | "off";
  linkTitles: boolean;
}

export const ChatLinkPrefsContext = createContext<ChatLinkPrefs | null>(null);

/** Linked pictures: shown at once, blurred until hovered, or left out. */
export function useChatImagesMode(): ChatLinkPrefs["images"] {
  const own = useContext(ChatLinkPrefsContext);
  const app = useSettings((s) => s.chatImages);
  return own ? own.images : app;
}

/** Whether the title of a linked page is looked up, which contacts the linked site. */
export function useChatLinkTitles(): boolean {
  const own = useContext(ChatLinkPrefsContext);
  const app = useSettings((s) => s.chatLinkTitles);
  return own ? own.linkTitles : app;
}

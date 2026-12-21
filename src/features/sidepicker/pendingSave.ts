import { shortLink } from "@/lib/imageLinks";
import type { SavableKind } from "./savable";

/** A picture the user ticked "Save to SidePicker" for, kept by the composer until its message is sent. */
export interface PendingSave {
  link: string;
  name: string;
  kind: SavableKind;
}

/** Whether the previewed link is still one of the words of the text that is about to be sent. */
export function stillInMessage(pending: PendingSave | null, text: string): boolean {
  return pending !== null && text.split(/\s+/).includes(pending.link);
}

/** The text with every link that has a shorter equivalent replaced by it. */
export function shortenLinks(text: string): string {
  return text.replace(/\S+/g, (word) => shortLink(word));
}

/** The text with the word `from` replaced by `to`. */
export function swapLink(text: string, from: string, to: string): string {
  return text.replace(/\S+/g, (word) => (word === from ? to : word));
}

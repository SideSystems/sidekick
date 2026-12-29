import { swapLink, type PendingSave } from "@/features/sidepicker/pendingSave";
import { savableKind } from "@/features/sidepicker/savable";

const discordPictures = (text: string) => [...new Set(text.split(/\s+/))].filter((word) => savableKind(word) === "discord-image");

export function hasDiscordPicture(text: string): boolean {
  return discordPictures(text).length > 0;
}

export interface CopiedMessage {
  text: string;
  /** The picture to add to SidePicker once the message is out, with the link of its copy. */
  save: PendingSave | null;
  /** The picture the user wanted saved could not be copied; the message goes out as typed. */
  saveFailed: boolean;
}

/** Discord's own picture links expire, so the message carries copies on the set uploader (`reupload` makes one; they are short, too). */
export async function copyDiscordPictures(
  draft: string,
  save: PendingSave | null,
  reupload: (link: string) => Promise<string>,
): Promise<CopiedMessage> {
  let text = draft;
  if (save?.kind === "discord-image") {
    try {
      const link = await reupload(save.link);
      text = swapLink(draft, save.link, link);
      save = { ...save, link };
    } catch {
      return { text: draft, save: null, saveFailed: true };
    }
  }
  for (const word of discordPictures(text)) {
    try {
      text = swapLink(text, word, await reupload(word));
    } catch {
      // The long link still works for now.
    }
  }
  return { text, save, saveFailed: false };
}

import { listen } from "@tauri-apps/api/event";
import { create } from "zustand";
import { call } from "@/lib/ipc";
import { describeError, toKickError } from "@/kick/errors";
import { uploadMediaFile } from "@/features/sidepicker/upload";
import { uploadHost } from "@/features/sidepicker/uploadHost";

export interface MediaUpload {
  id: string;
  name: string;
  video: boolean;
  /** The site it goes to; the setting can change meanwhile. */
  host: string;
  /** 0 to 100; at 100 everything is sent and the host is working on it. */
  percent: number;
  error: string | null;
}

/** Files on their way from the message box to the uploader. Outside the box: a long video goes on when the channel is changed. */
export const useMediaUploads = create<{
  uploads: MediaUpload[];
  /** Links of finished files whose message box was gone, for the next one. */
  links: string[];
}>(() => ({ uploads: [], links: [] }));

export function takeWaitingLinks(): string[] {
  const { links } = useMediaUploads.getState();
  if (links.length > 0) useMediaUploads.setState({ links: [] });
  return links;
}

export const isMedia = (type: string): boolean => type.startsWith("image/") || type.startsWith("video/");

const change = (id: string, patch: Partial<MediaUpload>): void =>
  useMediaUploads.setState((s) => ({ uploads: s.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));

export const dismissUpload = (id: string): void => useMediaUploads.setState((s) => ({ uploads: s.uploads.filter((u) => u.id !== id) }));

/** Stops a running upload; its link never gets into the message. */
export function cancelUpload(id: string): void {
  dismissUpload(id);
  void call("cancel_upload", { id }).catch(() => undefined);
}

let listening = false;

function followProgress(): void {
  if (listening) return;
  listening = true;
  // Without it the file still goes up, only the bar stays empty.
  listen<{ id: string; percent: number }>("upload-progress", ({ payload }) => change(payload.id, { percent: payload.percent })).catch(
    () => {
      listening = false;
    },
  );
}

/** Uploads a file and puts its link into the message. `insert` says whether its message box is still there; else the link waits for the next one. */
export async function uploadIntoMessage(file: File, insert: (link: string) => boolean): Promise<void> {
  followProgress();
  const id = crypto.randomUUID();
  const upload: MediaUpload = { id, name: file.name, video: file.type.startsWith("video/"), host: uploadHost(), percent: 0, error: null };
  // An earlier failure has been seen by now.
  useMediaUploads.setState((s) => ({ uploads: [...s.uploads.filter((u) => u.error === null), upload] }));
  try {
    const link = await uploadMediaFile(file, id);
    // Stopped at the last moment: the link came anyway.
    if (!useMediaUploads.getState().uploads.some((u) => u.id === id)) return;
    dismissUpload(id);
    if (!insert(link)) useMediaUploads.setState((s) => ({ links: [...s.links, link] }));
  } catch (e) {
    change(id, { error: e instanceof Error && !("kind" in e) ? e.message : describeError(toKickError(e)) });
  }
}

/**
 * The `<video>` elements of the live previews, used again instead of made anew. WebKitGTK opens a D-Bus connection for every element
 * that plays and, in the app, keeps it after the element is gone: a preview that rotates every 10 s used up the session bus's file
 * descriptors in about an hour, and the whole desktop went down with it.
 */
export function createVideoPool(create: () => HTMLVideoElement) {
  const idle: HTMLVideoElement[] = [];
  return {
    /** An element that is on no page, muted and at full volume. */
    take(): HTMLVideoElement {
      const video = idle.pop() ?? create();
      video.muted = true;
      video.volume = 1;
      return video;
    },
    /** Takes the element off the page and keeps it for the next preview. */
    release(video: HTMLVideoElement): void {
      video.pause();
      video.removeAttribute("src");
      video.remove();
      idle.push(video);
    },
  };
}

export const previewVideos = createVideoPool(() => {
  const video = document.createElement("video");
  video.playsInline = true;
  video.className = "size-full object-cover";
  return video;
});

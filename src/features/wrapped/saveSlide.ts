import { call } from "@/lib/ipc";
import { uploadClipboardImage } from "@/features/sidepicker/upload";
import { addPicture, loadSidePicker, useSidePicker } from "@/features/sidepicker/store";

/**
 * A picture of an element exactly as it is on screen: WebView2 takes the whole page (capture.rs) and the element is cut out,
 * its rounded corners left transparent. `radius` is in the element's own pixels, before any scaling of the page around it.
 */
export async function captureElement(element: HTMLElement, radius = 0): Promise<Blob> {
  // Let a change made just before (the save button hiding itself) reach the screen first.
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const rect = element.getBoundingClientRect();
  const page = await createImageBitmap(new Blob([await call<ArrayBuffer>("capture_page")], { type: "image/png" }));
  const k = page.width / window.innerWidth;
  const canvas = new OffscreenCanvas(Math.round(rect.width * k), Math.round(rect.height * k));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.beginPath();
  context.roundRect(0, 0, canvas.width, canvas.height, radius * (rect.width / element.offsetWidth) * k);
  context.clip();
  context.drawImage(page, rect.left * k, rect.top * k, rect.width * k, rect.height * k, 0, 0, canvas.width, canvas.height);
  page.close();
  return canvas.convertToBlob({ type: "image/png" });
}

/** Uploads the picture (ctrlv, as SidePicker does with pictures from the clipboard) and saves it in SidePicker. */
export async function saveToSidePicker(picture: Blob, name: string): Promise<void> {
  const link = await uploadClipboardImage(picture);
  // Before the boot load finishes (or after a dev reload) the store is empty, and saving would write only this picture.
  if (!useSidePicker.getState().loaded) await loadSidePicker();
  addPicture(link, name);
}

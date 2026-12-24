import { afterEach, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { setLanguage } from "@/i18n";
import { DetailedLogView } from "./DetailedLogSetting";

const view = (active: boolean, saved: boolean) =>
  renderToStaticMarkup(<DetailedLogView status={{ active, saved }} onChange={() => undefined} />);

afterEach(() => setLanguage("en"));

it("offers a restart only when the next start would differ", () => {
  expect(view(false, false)).not.toContain("Restart now");
  expect(view(true, true)).not.toContain("Restart now");
  expect(view(false, true)).toContain("Restart the app to record everything.");
  expect(view(true, false)).toContain("Restart the app to stop recording the details.");
});

it("shows the saved choice and speaks Czech", () => {
  expect(view(false, true)).toContain('aria-checked="true"');
  setLanguage("cs");
  expect(view(false, true)).toContain("Podrobné logování");
});

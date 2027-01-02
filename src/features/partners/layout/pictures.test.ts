import { expect, it } from "vitest";
import { paint, paintPlace } from "./paint";
import { onlyFiles, ownFiles } from "./pictures";
import { parseLayout } from "./schema";

const ICON = "0b9c2d1e-1111-4222-8333-444455556666.png";
const PICTURE = "0b9c2d1e-1111-4222-8333-444455557777.jpg";
const page = { bgType: "picture", bg: "#f0f0f0", picture: `own:${PICTURE}`, dark: 80 } as const;
const layout = {
  v: 1,
  blocks: [
    { id: "a", type: "list", look: "table", x: 0, y: 0, w: 4, h: 3, rows: [{ name: "CPU", value: `own:${ICON}`, icon: `own:${ICON}` }] },
  ],
  page,
};

it("finds the partner's own files, but not in texts", () => {
  expect(ownFiles(layout)).toEqual([ICON, PICTURE]);
  expect(ownFiles({ title: `own:${ICON}`, icon: "lucide:Gift" })).toEqual([]);
});

it("takes out the files that are not known and leaves the rest readable", () => {
  const left = onlyFiles(parseLayout(layout)!, new Set([ICON]));
  expect(ownFiles(left)).toEqual([ICON]);
  expect(left.page).toEqual({ bgType: "picture", bg: "#f0f0f0", dark: 80 });
  expect(parseLayout(left)).toEqual(left);
  expect(onlyFiles(layout, new Set()).blocks[0]!.rows[0]).toEqual({ name: "CPU", value: `own:${ICON}` });
});

it("darkens a picture, and chooses the text by what is left of its colour", () => {
  const { background, vars, light } = paintPlace(page);
  expect(background).toContain(`var(--own-${PICTURE.replace(".", "-")}, none)`);
  expect([vars["--color-paper"], light]).toEqual(["#ffffff", false]);
  expect(paint({ ...page, dark: 0 }).light).toBe(true);
});

it("without its file a picture is a plain colour", () => {
  expect(paint({ ...page, picture: undefined }).background).toContain("none 50% 50% / cover no-repeat #f0f0f0");
});

import { expect, it } from "vitest";
import { LOGO } from "@/features/home/DotHeading";
import { brandLine, brandLines } from "./brandLine";

it("puts the logo and the colours at SideKick, wherever the language has it", () => {
  expect(brandLine("Podpoř SideKick.")).toEqual(["Podpoř ", LOGO, { colored: "SideKick" }, "."]);
  expect(brandLine("Buď vidět.")).toEqual(["Buď vidět."]);
  expect(brandLines("Díky tobě SideKick běží dál.")).toEqual([["Díky tobě"], [LOGO, { colored: "SideKick" }, " běží dál."]]);
  expect(brandLines("SideKick runs.")).toEqual([[LOGO, { colored: "SideKick" }, " runs."]]);
});

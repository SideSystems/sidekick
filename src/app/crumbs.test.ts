import { expect, it } from "vitest";
import { pageUrlFor } from "./crumbs";

it("links a Kick video by its recording id, never by the number in the app's path", () => {
  const id = "01a22738-16c8-7ef3-9d94-0f98123d7af6";
  expect(pageUrlFor("/c/nightowl/videos/42", id)).toBe(`https://kick.com/nightowl/videos/${id}`);
  expect(pageUrlFor("/c/nightowl/videos/42")).toBeNull();
  expect(pageUrlFor("/c/nightowl/videos/42", "01a22738")).toBeNull();
  expect(pageUrlFor("/c/nightowl")).toBe("https://kick.com/nightowl");
  expect(pageUrlFor("/t/nightowl/videos/42")).toBe("https://www.twitch.tv/videos/42");
});

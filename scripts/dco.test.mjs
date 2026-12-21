import { describe, expect, test } from "vitest";
import { dcoErrors } from "./dco.mjs";

const commit = (message, email = "ana@example.com") => ({ sha: "abc1234", email, message });

describe("dcoErrors", () => {
  test("accepts a commit signed off by its author", () => {
    expect(dcoErrors([commit("fix: a thing\n\nSigned-off-by: Ana <ana@example.com>")])).toEqual([]);
  });

  test("matches the e-mail regardless of case", () => {
    expect(dcoErrors([commit("fix\n\nSigned-off-by: Ana <Ana@Example.com>")])).toEqual([]);
  });

  test("names a commit without a sign-off", () => {
    expect(dcoErrors([commit("fix: a thing")])).toEqual(["abc1234 has no Signed-off-by line"]);
  });

  test("names a commit signed off by someone else", () => {
    expect(dcoErrors([commit("fix\n\nSigned-off-by: Bo <bo@example.com>")])).toEqual([
      "abc1234 is signed off, but not by its author ana@example.com",
    ]);
  });

  test("does not count a sign-off quoted inside the text", () => {
    expect(dcoErrors([commit("docs: write `Signed-off-by: Ana <ana@example.com>` in commits")])).toEqual([
      "abc1234 has no Signed-off-by line",
    ]);
  });
});

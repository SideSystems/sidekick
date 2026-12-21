import { describe, expect, it } from "vitest";
import { shouldCelebrate, shouldOfferWelcome, stepsFor, afterDiscordSignIn } from "./wizardSteps";

const MUSIC = ["discord-id", "lanyard", "code", "confirm", "play", "done"];

describe("stepsFor", () => {
  it("asks first when it comes from the announcement", () => {
    expect(stepsFor({ status: null, signedIn: true, hasMusic: false, from: "announcement" })).toEqual([
      "intro",
      "benefits",
      "apply",
      "waiting",
    ]);
  });
  it("signs in before applying", () => {
    expect(stepsFor({ status: null, signedIn: false, hasMusic: false, from: "settings" })).toEqual([
      "benefits",
      "signin",
      "apply",
      "waiting",
    ]);
  });
  it("skips the benefits the first-run tour already showed", () => {
    expect(stepsFor({ status: null, signedIn: false, hasMusic: false, from: "onboarding" })).toEqual(["signin", "apply", "waiting"]);
  });
  it("skips the benefits the Partners page already shows", () => {
    expect(stepsFor({ status: null, signedIn: true, hasMusic: false, from: "page" })).toEqual(["apply", "waiting"]);
  });
  it("only waits while the application is pending", () => {
    expect(stepsFor({ status: "pending", signedIn: true, hasMusic: false, from: "settings" })).toEqual(["waiting"]);
  });
  it("goes to the music for an approved partner", () => {
    expect(stepsFor({ status: "approved", signedIn: true, hasMusic: false, from: "settings" })).toEqual(MUSIC);
    expect(stepsFor({ status: "approved", signedIn: true, hasMusic: true, from: "settings" })).toEqual(["done"]);
  });
  it("celebrates the approval, then the music", () => {
    expect(stepsFor({ status: "approved", signedIn: true, hasMusic: false, from: "approved" })).toEqual(["approved", ...MUSIC]);
  });
  it("lets a rejected streamer apply again", () => {
    const steps = stepsFor({ status: "rejected", signedIn: true, hasMusic: false, from: "settings" });
    expect(steps).toContain("apply");
    expect(steps[0]).not.toBe("waiting");
  });
});

describe("shouldOfferWelcome", () => {
  it("skips partners and pending applicants, offers everyone else", () => {
    expect(shouldOfferWelcome("approved")).toBe(false);
    expect(shouldOfferWelcome("pending")).toBe(false);
    expect(shouldOfferWelcome(null)).toBe(true);
    expect(shouldOfferWelcome(undefined)).toBe(true);
  });
});

describe("shouldCelebrate", () => {
  it("celebrates an approval once, and never over another dialog", () => {
    expect(shouldCelebrate("approved", false, false)).toBe(true);
    expect(shouldCelebrate("approved", true, false)).toBe(false);
    expect(shouldCelebrate("approved", false, true)).toBe(false);
    expect(shouldCelebrate("pending", false, false)).toBe(false);
  });
});

describe("afterDiscordSignIn", () => {
  it("drops the code and confirm steps, keeps Lanyard and the song", () => {
    expect(afterDiscordSignIn(MUSIC as never)).toEqual(["discord-id", "lanyard", "play", "done"]);
  });
});

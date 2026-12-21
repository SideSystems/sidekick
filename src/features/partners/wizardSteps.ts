import type { PartnerStatus } from "./partners";

export type PartnerStepId =
  "intro" | "benefits" | "signin" | "apply" | "waiting" | "approved" | "discord-id" | "lanyard" | "code" | "confirm" | "play" | "done";

/** Where the wizard was opened from. */
export type WizardFrom = "settings" | "page" | "onboarding" | "announcement" | "approved";

const MUSIC: PartnerStepId[] = ["discord-id", "lanyard", "code", "confirm", "play", "done"];

/** The steps the SideKick Partner wizard shows, from where the streamer stands. */
export function stepsFor({
  status,
  signedIn,
  hasMusic,
  from,
}: {
  status: PartnerStatus | null;
  signedIn: boolean;
  hasMusic: boolean;
  from: WizardFrom;
}): PartnerStepId[] {
  if (status === "approved") {
    if (from === "approved") return ["approved", ...(hasMusic ? ["done" as const] : MUSIC)];
    return hasMusic ? ["done"] : MUSIC;
  }
  if (status === "pending") return ["waiting"];
  const steps: PartnerStepId[] = [];
  if (from === "announcement") steps.push("intro");
  // The first-run tour and the Partners page have just shown what partners get.
  if (from !== "onboarding" && from !== "page") steps.push("benefits");
  if (!signedIn) steps.push("signin");
  steps.push("apply", "waiting");
  return steps;
}

/** The one-time announcement is for streamers who are not partners yet (or whose status is not known yet). */
export function shouldOfferWelcome(status: PartnerStatus | null | undefined): boolean {
  return status !== "approved" && status !== "pending";
}

/** The "you were approved" celebration: once, and never over another dialog. */
export function shouldCelebrate(status: PartnerStatus | null | undefined, celebrated: boolean, dialogOpen: boolean): boolean {
  return status === "approved" && !celebrated && !dialogOpen;
}

/** Signed in with Discord, the account is proven: the status-code steps are left out. */
export function afterDiscordSignIn(ids: readonly PartnerStepId[]): PartnerStepId[] {
  return ids.filter((id) => id !== "code" && id !== "confirm");
}

import { z } from "zod";
import { readPersisted, writePersisted } from "@/lib/persist";
import { usePartnerStore } from "@/features/partners/partners";
import { openPartnerWizard } from "@/features/partners/partnerWizardStore";
import { shouldOfferWelcome } from "@/features/partners/wizardSteps";

const STORAGE_KEY = "partner-welcome";

/** Where the announcement leads when it closes: the tip on panels (which goes on to the rest), or its preview. */
function next(preview: boolean): void {
  void import("./PanelsTip").then((m) => (preview ? m.previewPanelsTip() : m.offerPanelsTip()));
}

/**
 * Right after the release notes of the update that brought SideKick Partners: "do you stream?", once, as the partner wizard's first
 * step. A viewer closes it with one click. Partners and applicants (when their status is known already) skip it.
 */
export async function offerPartnerWelcome(): Promise<void> {
  const seen = await readPersisted(STORAGE_KEY, z.literal(true)).catch(() => true as const);
  if (seen) return next(false);
  void writePersisted(STORAGE_KEY, true).catch(() => undefined);
  if (!shouldOfferWelcome(usePartnerStore.getState().me?.status)) return next(false);
  openPartnerWizard("announcement", { then: () => next(false) });
}

/** Opens the announcement to see how it looks; remembers nothing. */
export function previewPartnerWelcome(): void {
  openPartnerWizard("announcement", { preview: true, then: () => next(true) });
}

import { create } from "zustand";
import type { WizardFrom } from "./wizardSteps";

interface PartnerWizardState {
  open: boolean;
  from: WizardFrom;
  /** A preview remembers nothing. */
  preview: boolean;
  /** Called once it has closed (the announcement goes on to the next one). */
  then: (() => void) | null;
}

/** The SideKick Partner wizard: whether it is open, and where from (that decides its first steps). */
export const usePartnerWizard = create<PartnerWizardState>(() => ({ open: false, from: "settings", preview: false, then: null }));

export function openPartnerWizard(from: WizardFrom, options: { preview?: boolean; then?: () => void } = {}): void {
  usePartnerWizard.setState({ open: true, from, preview: options.preview ?? false, then: options.then ?? null });
}

export function closePartnerWizard(): void {
  const { then } = usePartnerWizard.getState();
  usePartnerWizard.setState({ open: false, then: null });
  then?.();
}

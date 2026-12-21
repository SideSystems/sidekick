import { create } from "zustand";

/** Drives the "you're all set" popup shown right after a successful sign-in. */
export const useSignInWelcome = create<{ name: string | null; shownAt: number }>(() => ({ name: null, shownAt: 0 }));

export function showSignInWelcome(name: string): void {
  useSignInWelcome.setState({ name, shownAt: Date.now() });
}

export function hideSignInWelcome(): void {
  useSignInWelcome.setState({ name: null });
}

import { create } from "zustand";

/** Whether Kick ended a sign-in the user had (not a sign-out), until they sign in again or close the notice. */
export const useSessionLost = create<{ lost: boolean }>(() => ({ lost: false }));

export function noteSessionLost(): void {
  useSessionLost.setState({ lost: true });
}

export function clearSessionLost(): void {
  useSessionLost.setState({ lost: false });
}

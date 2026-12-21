import { create } from "zustand";

/** A request from outside the chat list (the `/user` command) to open a chatter's card in it. */
interface UserCardRequest {
  username: string;
  /** Distinguishes a second request for the same name. */
  seq: number;
  /** Where the card points (a clicked name); else it opens at the lower middle of the chat. */
  anchor?: DOMRect;
}

let seq = 0;

export const useUserCardRequest = create<{ request: UserCardRequest | null }>(() => ({ request: null }));

export function requestUserCard(username: string, anchor?: Element): void {
  useUserCardRequest.setState({ request: { username, seq: ++seq, anchor: anchor?.getBoundingClientRect() } });
}

export function clearUserCardRequest(): void {
  useUserCardRequest.setState({ request: null });
}

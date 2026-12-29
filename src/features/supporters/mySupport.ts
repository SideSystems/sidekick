/** The signed-in person's own support: how long it runs, what they own and wear. The server decides all of it. */
import { useEffect } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "@/features/auth/session";
import { getLanguage, t } from "@/i18n";
import { toKickError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { openExternal } from "@/lib/open";
import { BOX_MINUTES, rememberBoxes, useShownMinutes, useWaitingBoxes } from "./boxTime";
import { DEFAULT_LOOK, knownLook, tierFor, type Look } from "./looks";
import { setSupporters, useSupportersStore, type Supporter } from "./supporters";

/** `month` renews by itself, `once` is paid for a time, `cancelled` runs out, `failed` waits for a working card. */
export type SupportState = "none" | "month" | "once" | "cancelled" | "failed" | "ended";

/** Times are milliseconds. */
export interface MySupport {
  state: SupportState;
  activeUntil: number | null;
  nextPaymentAt: number | null;
  totalDays: number;
  since: number | null;
  /** Ids of pieces beyond the basic ones, e.g. `frame:dragon`. */
  owned: string[];
  /** Their own background: how the last upload stands, and the file they see. Null when they never had one. */
  background: { id: string | null; status: "pending" | "approved" | "rejected" | "removed" } | null;
  /** The one free piece at the start is still to be chosen. */
  canChoose: boolean;
  boxes: number;
  minutesToday: number;
  number: number | null;
  look: Look | null;
  accent: boolean;
  badgeHidden: boolean;
  listed: boolean;
  onTwitch: boolean;
  twitchLogin: string | null;
}

const KEY = ["my-support"];
const BACK_MS = 10_000;
/** The shop or the payment page was opened, so something may have changed when the person comes back. */
let away = false;

export function useMySupport() {
  const signedIn = useSession((s) => s.phase === "signed_in");
  const id = useSession((s) => s.user?.id ?? null);
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...KEY, id],
    queryFn: async (): Promise<MySupport> => {
      const me = await call<Omit<MySupport, "look"> & { look: unknown }>("supporters_me");
      if (id !== null) rememberBoxes(id, { ...me, supports: me.activeUntil !== null });
      return { ...me, look: me.look === null ? null : knownLook(me.look) };
    },
    enabled: signedIn,
    staleTime: 60_000,
    retry: false,
  });
  const { dataUpdatedAt } = query;
  useEffect(() => {
    const onFocus = () => {
      if (away && Date.now() - dataUpdatedAt >= BACK_MS) void client.invalidateQueries({ queryKey: KEY });
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [client, dataUpdatedAt]);
  return query;
}

/** Today's minutes towards the box, going up while they are shown. Asks the server again once a box is earned meanwhile. */
export function useBoxMinutes({ boxes, minutesToday }: Pick<MySupport, "boxes" | "minutesToday">): number {
  const minutes = Math.min(BOX_MINUTES, useShownMinutes(minutesToday));
  const client = useQueryClient();
  const earned = useWaitingBoxes((s) => s.boxes) > boxes;
  useEffect(() => {
    if (earned) void client.invalidateQueries({ queryKey: KEY });
  }, [earned, client]);
  return minutes;
}

const SAMPLE_DAYS = 126;

/** The person's card as it is now; somebody without support sees a sample. */
export function ownPreview(me: MySupport | undefined): Supporter {
  const days = me && me.state !== "none" ? me.totalDays : SAMPLE_DAYS;
  const look = me?.look ?? DEFAULT_LOOK;
  return {
    kickUserId: 1,
    twitchLogin: null,
    tier: tierFor(days),
    past: false,
    look,
    ownBackground: me?.background?.id ?? null,
    accent: false,
    since: new Date(me?.since ?? Date.now() - SAMPLE_DAYS * 86_400_000).toISOString().slice(0, 10),
    number: look.showNumber ? (me?.number ?? null) : null,
    days: look.showDays ? days : null,
  };
}

export type SupportChanges = Partial<Pick<MySupport, "accent" | "badgeHidden" | "listed" | "onTwitch"> & { look: Look }>;

/** What the public list says about this person, made here: it leaves them out while they hide their heart. */
function ownRow(id: number, me: MySupport): Supporter {
  return {
    kickUserId: id,
    twitchLogin: null,
    tier: tierFor(me.totalDays),
    past: me.activeUntil === null,
    look: me.look ?? DEFAULT_LOOK,
    ownBackground: null,
    accent: me.accent,
    since: new Date(me.since ?? Date.now()).toISOString().slice(0, 10),
    number: null,
    days: null,
  };
}

/** Saves what is sent and shows it in this app at once; others see it when their list refreshes. */
export async function saveSupport(changes: SupportChanges, me: MySupport): Promise<void> {
  await call("supporters_look", { changes });
  const id = useSession.getState().user?.id;
  const { byKickId } = useSupportersStore.getState();
  if (id === undefined || (!byKickId.has(id) && me.state === "none")) return;
  const next = { ...me, ...changes };
  const rows = byKickId.has(id) ? [...byKickId.values()] : [...byKickId.values(), ownRow(id, me)];
  if (next.badgeHidden) return setSupporters(rows.filter((s) => s.kickUserId !== id));
  setSupporters(
    rows.map((s) => {
      if (s.kickUserId !== id) return s;
      const wanted = next.look ?? s.look;
      const wearsOwn = wanted.background === "own";
      // Here as for others: one that waits does not show yet.
      const ownBackground = !wearsOwn ? null : me.background?.status === "approved" ? me.background.id : s.ownBackground;
      const look = wearsOwn && !ownBackground ? { ...wanted, background: "gradient" } : wanted;
      return {
        ...s,
        look,
        ownBackground,
        accent: next.accent,
        twitchLogin: next.onTwitch ? next.twitchLogin : null,
        number: look.showNumber ? me.number : null,
        days: look.showDays ? me.totalDays : null,
      };
    }),
  );
}

/** Marks every change of the look. The server replaces the whole look, so one must be saved and read back before the next starts from it. */
export const SAVING = ["save-support"];
const SWITCHING = [...SAVING, "switch"];

export const useSwitchesSaving = () => useIsMutating({ mutationKey: SWITCHING }) > 0;

/** Puts what was saved into this app's copy: reading it back can fail, and the next change must not start from the old look. */
export const keepSaved = (client: QueryClient, changes: SupportChanges) =>
  client.setQueryData<MySupport>([...KEY, useSession.getState().user?.id ?? null], (me) => me && { ...me, ...changes });

/** The switches: `now` moves at once and goes back if the server refuses. */
export function useSaveSupport(me: MySupport) {
  const client = useQueryClient();
  const saving = useIsMutating({ mutationKey: SAVING }) > 0;
  const save = useMutation({
    mutationKey: SWITCHING,
    mutationFn: (changes: SupportChanges) => (changes.onTwitch ? linkTwitch() : saveSupport(changes, me)),
    onSuccess: (_, changes) => void keepSaved(client, changes),
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
  return { save, saving, now: save.isPending ? { ...me, ...save.variables } : me };
}

export const chooseStart = (id: string) => call("supporters_choose", { id });
export const linkTwitch = () => call("supporters_link_twitch");

const shopUrl = () => `https://sidekick.side-systems.eu/${getLanguage() === "cs" ? "support" : "support-en"}`;

class ShopNotOpened extends Error {}

export async function openShop(): Promise<void> {
  away = true;
  try {
    await openExternal(shopUrl());
  } catch {
    throw new ShopNotOpened();
  }
}

/** Stripe's own page: cancel, change the card, receipts. */
export function openPortal(): Promise<void> {
  away = true;
  return call("supporters_portal", { lang: getLanguage() });
}

/** What went wrong, in words. The shared texts speak about Kick, which has no part in most of this. */
export function supportError(error: unknown): string {
  if (error instanceof ShopNotOpened) {
    return t("Your browser didn't open. Go to {address}.", { address: shopUrl().replace("https://", "") });
  }
  const { kind, detail } = toKickError(error);
  if (kind === "unauthorized") return t("Your Kick session ended. Sign in again.");
  switch (detail) {
    case "other_app":
      return t("This works only in SideKick from our website, not in your own build.");
    case "no_payments":
      return t("There are no payments on your account yet.");
    case "twitch_taken":
      return t("This Twitch account already belongs to another supporter.");
    case "twitch_rejected":
      return t("Twitch did not confirm your account. Sign in to Twitch again.");
    case "too_large":
    case "bad_file":
      return t("The server refused the file. Try another one.");
    case "chosen":
      return t("You have already chosen your free look.");
    default:
      return t("SideKick's server didn't answer. Try again in a moment.");
  }
}

interface SupportCopy {
  title: string;
  line: string;
  /** What the buttons open. */
  hint: string;
  buttons: { label: string; opens: "shop" | "portal"; main?: boolean }[];
}

const longDate = (time: number) =>
  new Intl.DateTimeFormat(getLanguage() === "cs" ? "cs" : "en-US", { day: "numeric", month: "long", year: "numeric" }).format(time);

/** The words and buttons for where somebody's support stands. */
export function supportCopy({
  state,
  activeUntil,
  nextPaymentAt,
}: Pick<MySupport, "state" | "activeUntil" | "nextPaymentAt">): SupportCopy {
  const date = activeUntil === null ? "" : longDate(activeUntil);
  const stripe = t("You cancel, change the card and get receipts on Stripe's page. It opens in your browser.");
  switch (state) {
    case "month":
      return {
        title: t("Your support is running"),
        line: nextPaymentAt === null ? "" : t("Next payment on {date}, $3.", { date: longDate(nextPaymentAt) }),
        hint: stripe,
        buttons: [{ label: t("Manage payments"), opens: "portal" }],
      };
    case "once":
      return {
        title: t("Support until {date}", { date }),
        line: t("Paid once. Nothing is charged by itself."),
        hint: t("Both open in your browser."),
        buttons: [
          { label: t("Extend"), opens: "shop", main: true },
          { label: t("Receipts"), opens: "portal" },
        ],
      };
    case "cancelled":
      return {
        title: t("Cancelled, runs until {date}", { date }),
        line: t("No more payments will come. After that your heart turns grey, but your time and collection stay."),
        hint: t("Both open Stripe's page in your browser."),
        buttons: [
          { label: t("Resume the subscription"), opens: "portal", main: true },
          { label: t("Manage payments"), opens: "portal" },
        ],
      };
    case "failed":
      return {
        title: t("The payment did not go through"),
        line: t("Check your card so that you don't lose your support."),
        hint: stripe,
        buttons: [{ label: t("Fix the payment"), opens: "portal", main: true }],
      };
    case "ended":
      return {
        title: t("Your support has ended"),
        line: t("The time you supported and your collection are waiting for you."),
        hint: t("Both open in your browser."),
        buttons: [
          { label: t("Support again"), opens: "shop", main: true },
          { label: t("Receipts"), opens: "portal" },
        ],
      };
    case "none":
      return {
        title: t("You don't support SideKick yet"),
        line: t("This is what your card could look like."),
        hint: t("Opens the support page in your browser."),
        buttons: [{ label: t("Support SideKick"), opens: "shop", main: true }],
      };
  }
}

import fbiRaid from "@/assets/events/f-bi-raid.gif";
import hogRider from "@/assets/events/hog-rider.webp";
import minionsArmyClip from "@/assets/events/minions_army_2.gif";
import avoongers from "@/assets/events/avoongers.webp";
import rfaRaid from "@/assets/events/rfa-raid.gif";
import type { ChatMessage } from "@/kick/types";
import { giftPower, kicksPower, NEW_SUB_POWER, raidPower, resubPower } from "./eventPower";
import { t, tn } from "@/i18n";

const SIGNAL = "#53fc18";
const GOLD = "#ffc933";
const AMBER = "#ff9f43";

/** How loud an event is drawn: 0 quiet (a soft line), 1 notable (a number as a watermark), 2 big (a solid block). */
export type EventLevel = 0 | 1 | 2;

/**
 * An event of the stream (a sub, a gift, Kicks, a reward, a raid) with everything a style needs to draw it. The styles
 * differ only in how they look: what is said, how loud it is and what celebrates comes from here.
 */
/** A picture that goes with an event. `framed`: a plain rectangle (a clip), not a cut-out figure that could stand out of the card; `wide`: much wider than tall, so it needs a wider frame. */
export interface Mascot {
  src: string;
  framed: boolean;
  wide?: boolean;
}

export interface EventModel {
  level: EventLevel;
  /** A #rrggbb colour. */
  accent: string;
  icon: "star" | "gift" | "rocket";
  who: string;
  /** The line is read as: who, `pre`, `em` (the event itself), `post`, `target`. */
  pre: string;
  em: string;
  post: string;
  target?: string;
  /** A small line under it. */
  note?: string;
  /** The number the event is about, with its unit. */
  big?: { value: number; unit: string };
  /** A picture that stands behind the event, faded: the Kicks gift itself. */
  image?: string;
  /** A picture that goes with the event at full strength, the one a raid brings along. `framed`: it is a plain rectangle (a clip), not a cut-out figure that could stand out of the card. */
  mascot?: Mascot;
  /** A gift lists everyone who got a sub, one per line, under it. */
  recipients: string[];
  /** False for a later chunk of a big gift: the event was shown with the first chunk, this is only more names. */
  headline: boolean;
  /** How big a celebration it earns (0 for none) and in what shape. */
  power: number;
  shapes?: Array<"square" | "circle" | "star">;
  /** Degrees; 90 is straight up. */
  angle?: number;
}

/** The pictures a raid can bring: a cut-out Hog Rider that charges in, a clip of a horn being blown, four heroes on a roof, a clip of the minions cheering, or a door being breached. */
const RAID_MASCOTS: readonly Mascot[] = [
  { src: hogRider, framed: false },
  { src: rfaRaid, framed: true },
  { src: avoongers, framed: true, wide: true },
  { src: minionsArmyClip, framed: true, wide: true },
  { src: fbiRaid, framed: true, wide: true },
];

/** A stable pick from a list by a key, so a raid keeps its picture whenever it is drawn again. */
const pickBy = <T>(items: readonly T[], key: string): T => items[[...key].reduce((sum, c) => sum + c.charCodeAt(0), 0) % items.length] as T;

const accentForMonths = (months: number) => (months >= 36 ? AMBER : months >= 12 ? GOLD : SIGNAL);

/** From how big a celebration an event earns: any is notable, a raid-sized one is big. */
const levelOf = (power: number): EventLevel => (power >= 1 ? 2 : power > 0 ? 1 : 0);

/** What most events share; a function, so each gets its own list. */
const base = () => ({ recipients: [] as string[], headline: true, pre: "", post: "" });

/** The event a chat row stands for, or null when it is an ordinary message. */
export function describeEvent(message: ChatMessage): EventModel | null {
  const who = message.sender.username;

  if (message.raid) {
    const power = raidPower(message.raid.viewers);
    return {
      ...base(),
      level: 2,
      accent: SIGNAL,
      icon: "rocket",
      who,
      pre: "is",
      em: "raiding",
      post: "the channel",
      big: { value: message.raid.viewers, unit: "viewers" },
      power,
      mascot: pickBy(RAID_MASCOTS, message.id),
    };
  }

  if (message.kicks) {
    if (message.deleted) return null;
    const { amount, name, color, imageUrl } = message.kicks;
    const power = kicksPower(amount);
    return {
      ...base(),
      level: levelOf(power),
      accent: color ?? SIGNAL,
      icon: "gift",
      who,
      pre: "gifted",
      em: name,
      big: { value: amount, unit: "kicks" },
      power,
      ...(imageUrl ? { image: imageUrl } : {}),
    };
  }

  if (message.reward) {
    return {
      ...base(),
      level: 0,
      accent: message.reward.color ?? SIGNAL,
      icon: "gift",
      who,
      pre: "redeemed",
      em: message.reward.title,
      power: 0,
    };
  }

  const sub = message.sub;
  if (!sub) return null;

  if (sub.kind === "new") {
    return { ...base(), level: 0, accent: SIGNAL, icon: "star", who, em: "subscribed", power: NEW_SUB_POWER, shapes: ["star"], angle: 90 };
  }

  if (sub.kind === "resub") {
    const power = resubPower(sub.months);
    const level = levelOf(power);
    return {
      ...base(),
      level,
      accent: accentForMonths(sub.months),
      icon: "star",
      who,
      // A quiet event has no number beside it, so the length of the subscription goes in the line.
      em:
        level === 0
          ? t("celebrates {amount} subscribed", { amount: tn(sub.months, "{count} month", "{count} months") })
          : "celebrates a subscriber anniversary",
      big: { value: sub.months, unit: sub.months === 1 ? t("month") : t("months") },
      power,
      ...(sub.months >= 36 ? { shapes: ["star", "square"] as Array<"star" | "square"> } : {}),
    };
  }

  const count = Math.max(sub.count, sub.recipients.length, 1);
  if (!sub.header) {
    return { ...base(), headline: false, level: 0, accent: SIGNAL, icon: "gift", who, em: "gifted", recipients: sub.recipients, power: 0 };
  }
  if (count === 1) {
    return { ...base(), level: 0, accent: SIGNAL, icon: "gift", who, em: "gifted a sub", post: "to", target: sub.recipients[0], power: 0 };
  }
  const power = giftPower(count);
  const anonymous = who === "Anonymous";
  return {
    ...base(),
    level: levelOf(power),
    accent: SIGNAL,
    icon: "gift",
    who,
    em: t("gifted {v1} subs", { v1: count.toLocaleString() }),
    post: "to the community",
    ...(!anonymous && sub.total !== null ? { note: t("{v1} gifted in this channel", { v1: sub.total.toLocaleString() }) } : {}),
    big: { value: count, unit: "subs" },
    recipients: sub.recipients,
    power,
  };
}

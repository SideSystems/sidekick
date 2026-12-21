import { useEffect, useMemo, useState } from "react";
import type { Emote } from "@/kick/emotes";
import { getSevenTvGlobal } from "@/kick/thirdParty/sevenTv";
import type { ChatMessage, MessagePart } from "@/kick/types";
import { t } from "@/i18n";

/** Made-up chat for the setup tour. Nothing here touches Kick: it is drawn by the same rows the real chat uses. */

const face = (fill: string, mouth: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><circle cx="14" cy="14" r="13" fill="${fill}"/><circle cx="9.5" cy="11" r="2" fill="#07150a"/><circle cx="18.5" cy="11" r="2" fill="#07150a"/>${mouth}</svg>`,
  )}`;

const demoEmote = (name: string, url: string): Emote => ({
  name,
  url,
  previewUrl: url,
  source: "7tv-global",
  zeroWidth: false,
  kickId: null,
  locked: false,
});

/** Drawn here, so there is something to show offline or while 7TV answers. */
const FALLBACK = [
  demoEmote("Pog7", face("#53fc18", '<ellipse cx="14" cy="19.5" rx="3.2" ry="3.8" fill="#07150a"/>')),
  demoEmote("LULW", face("#f5b13d", '<path d="M8 17.5q6 8 12 0z" fill="#07150a"/>')),
  demoEmote("Hype7", face("#5fa8ff", '<path d="M8.5 18q5.5 5 11 0" stroke="#07150a" stroke-width="2" fill="none"/>')),
];

/** Names of 7TV's global emotes that chat knows well, tried first. */
const PREFERRED = ["EZ", "Clap", "OMEGALUL", "KEKW", "Sadge", "peepoHappy", "monkaS", "catJAM", "Pog", "PogChamp", "FeelsOkayMan"];

let globalEmotes: Promise<Emote[]> | null = null;

/** 7TV's global set, fetched once; empty when 7TV can't be reached. */
function loadGlobal(): Promise<Emote[]> {
  globalEmotes ??= getSevenTvGlobal().then(
    (set) => set?.emotes ?? [],
    () => [],
  );
  return globalEmotes;
}

/** Three real 7TV emotes to show, picked from the global set by well-known names first. */
function pick(emotes: readonly Emote[]): Emote[] {
  const usable = emotes.filter((e) => !e.zeroWidth);
  const byName = new Map(usable.map((e) => [e.name, e]));
  const chosen = PREFERRED.flatMap((name) => byName.get(name) ?? []);
  for (const e of usable) if (!chosen.includes(e)) chosen.push(e);
  return chosen.slice(0, 3);
}

export interface DemoEmotes {
  /** The words chat turns into pictures: 7TV's own emotes once they arrive, and the drawn ones as a start. */
  words: ReadonlyMap<string, Emote>;
  /** Three emotes, to put in messages and combos. */
  emotes: readonly Emote[];
}

/** Real 7TV emotes for the tour's chat, so the words it writes become the pictures a viewer would see. */
export function useDemoEmotes(on: boolean): DemoEmotes {
  const [real, setReal] = useState<Emote[]>([]);
  useEffect(() => {
    let alive = true;
    void loadGlobal().then((all) => alive && setReal(pick(all)));
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => {
    const emotes = real.length === 3 ? real : FALLBACK;
    return { emotes, words: on ? new Map([...FALLBACK, ...real].map((e) => [e.name, e] as const)) : new Map() };
  }, [real, on]);
}

const text = (value: string): MessagePart => ({ type: "text", text: value });

const NAMES: Array<[name: string, color: string]> = [
  ["nova_k", "#53fc18"],
  ["mikoto", "#f5b13d"],
  ["rafael", "#5fa8ff"],
  ["juniper", "#ff7ab8"],
  ["orbit", "#b48cff"],
];

let counter = 0;

function base(partial: Partial<ChatMessage> & Pick<ChatMessage, "parts">, who: number, at: number): ChatMessage {
  const [username, color] = NAMES[who % NAMES.length] as [string, string];
  return {
    id: `demo-${++counter}`,
    createdAt: at,
    // Id 0 (like the test events) so the 7TV lookup asks about nobody.
    sender: { id: 0, username, color, roles: [], badges: [] },
    replyTo: null,
    deleted: false,
    ...partial,
  };
}

/** A line of chat, `who` picking the name. */
export const chatLine = (who: number, parts: MessagePart[], at = Date.now()): ChatMessage => base({ parts }, who, at);

/** What the tour's chat says, with `e` the three emotes' names. */
export const script = (e: readonly Emote[]): Array<(who: number) => ChatMessage> => [
  (who) => chatLine(who, [text(`he really did that ${e[1]?.name}`)]),
  (who) => chatLine(who, [text(`${e[0]?.name}`)]),
  (who) => chatLine(who, [text("gg, best stream this week")]),
  (who) => chatLine(who, [text("hi chat, first time here")]),
  (who) => chatLine(who, [text(`${e[2]?.name} ${e[2]?.name}`)]),
  (who) => chatLine(who, [text(`that clutch was insane ${e[0]?.name}`)]),
];

/** Chat for the people step: a friend who mentions you, a line with a word to highlight, and an ordinary one. */
export function peopleLines(me: string, word: string): ChatMessage[] {
  return [
    chatLine(2, [text("anyone know what song this is?")]),
    chatLine(0, [text(`@${me} did you see that last fight`)]),
    chatLine(1, [text(`${word} incoming, hold on`)]),
    chatLine(3, [text("gg")]),
  ];
}

/** The notices a stream produces, new each call so they celebrate as fresh ones do. */
export function demoEvents(at = Date.now()): ChatMessage[] {
  return [
    base({ parts: [], sub: { kind: "gift", months: 0, recipients: ["Nova", "Pixel", "Maple"], count: 3, total: 57, header: true } }, 3, at),
    base(
      {
        parts: [text("A year already, time flies!")],
        sub: { kind: "resub", months: 12, recipients: [], count: 0, total: null, header: false },
      },
      1,
      at + 1,
    ),
    base(
      {
        parts: [text("keep going!")],
        kicks: { giftId: "full_send", name: t("Full Send"), amount: 100, color: "#53fc18", imageUrl: null, transactionId: null },
      },
      0,
      at + 2,
    ),
    base({ parts: [], raid: { viewers: 1234 } }, 4, at + 3),
  ];
}

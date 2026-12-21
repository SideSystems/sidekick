import { useCallback, useEffect, useRef, useState } from "react";
import { addressesUser, renderMessage, type Emote } from "@/kick/emotes";
import { useSettings } from "@/features/settings/settings";
import type { ChatBuffer } from "./chatBuffer";
import { playSound } from "./chatSounds";
import { COMBO_MIN, COMBO_TIMEOUT_MS, ComboTracker, containsHighlight, singleEmote, type Combo } from "./chatSignals";

export interface Flyer {
  id: number;
  url: string;
  /** Horizontal start, % of the layer. */
  left: number;
  durationMs: number;
  size: number;
}

/** Flying emotes on screen at once. */
const MAX_FLYERS = 15;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/**
 * Reacts to new live messages (history doesn't count): tracks emote combos,
 * launches flying emotes during one, and plays mention/highlight sounds.
 */
/** `sounds` off keeps the mention and highlight sounds quiet: SideChat is a second view of a chat that already dings in the main window. */
export function useChatEffects(
  buffer: ChatBuffer,
  words: ReadonlyMap<string, Emote>,
  myName: string | null,
  sounds = true,
  combos = true,
  flying = true,
) {
  const [combo, setCombo] = useState<Combo | null>(null);
  const [flyers, setFlyers] = useState<Flyer[]>([]);
  const wordsRef = useRef(words);
  wordsRef.current = words;
  const nameRef = useRef(myName);
  nameRef.current = myName;
  const soundsRef = useRef(sounds);
  soundsRef.current = sounds;
  /** SideChat can switch the combo counter and the flying emotes off for itself; they never come on against the main settings. */
  const showRef = useRef({ combos, flying });
  showRef.current = { combos, flying };

  useEffect(() => {
    const tracker = new ComboTracker();
    let lastReceived = buffer.getSnapshot().received;
    let expireTimer: ReturnType<typeof setTimeout> | undefined;
    let flyerId = 0;

    const unsubscribe = buffer.subscribe(() => {
      const snapshot = buffer.getSnapshot();
      const fresh = snapshot.received - lastReceived;
      lastReceived = snapshot.received;
      if (fresh <= 0) return;
      const settings = useSettings.getState();
      const me = nameRef.current?.toLowerCase() ?? null;
      const now = Date.now();
      let mention = false;
      let highlight = false;
      const launch: Flyer[] = [];

      for (const message of snapshot.messages.slice(-fresh)) {
        const own = me !== null && message.sender.username.toLowerCase() === me;
        if (!own && me && addressesUser(message, me)) mention = true;
        if (!own && containsHighlight(message.parts, settings.highlightWords)) highlight = true;
        const current = tracker.push(singleEmote(renderMessage(message.parts, wordsRef.current)), message.sender.id, now);
        if (
          current &&
          current.count >= settings.flyingEmotesThreshold &&
          settings.flyingEmotes &&
          showRef.current.flying &&
          !reducedMotion.matches
        ) {
          launch.push({
            id: ++flyerId,
            url: current.emote.previewUrl || current.emote.url,
            left: 5 + Math.random() * 80,
            durationMs: 2_600 + Math.random() * 1_400,
            size: 28 + Math.round(Math.random() * 20),
          });
        }
      }

      const current = tracker.current();
      const nextCombo = settings.comboCounter && showRef.current.combos && current && current.count >= COMBO_MIN ? current : null;
      setCombo((prev) => (prev?.emote.name === nextCombo?.emote.name && prev?.count === nextCombo?.count ? prev : nextCombo));
      clearTimeout(expireTimer);
      expireTimer = setTimeout(() => {
        tracker.expire(Date.now());
        setCombo(null);
      }, COMBO_TIMEOUT_MS + 50);
      if (launch.length) setFlyers((list) => [...list, ...launch].slice(-MAX_FLYERS));
      if (!soundsRef.current) return;
      if (mention && settings.mentionSound) playSound(settings.mentionSoundId, settings.mentionVolume);
      else if (highlight && settings.highlightSound) playSound(settings.highlightSoundId, settings.highlightVolume);
    });

    return () => {
      unsubscribe();
      clearTimeout(expireTimer);
    };
  }, [buffer]);

  const landed = useCallback((id: number) => setFlyers((list) => list.filter((f) => f.id !== id)), []);
  return { combo, flyers, landed };
}

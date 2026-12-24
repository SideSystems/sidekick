import { useEffect, useRef } from "react";
import { useSettings, type Settings } from "@/features/settings/settings";
import { t } from "@/i18n";
import { platform, type Platform } from "@/lib/platform";
import type { NativeAudioShape } from "./mpvEngine";

/** How a stream's sound is shaped: bass and treble in dB, and how hard loud parts are pulled towards quiet ones (0–1). */
export interface AudioValues {
  bass: number;
  treble: number;
  compression: number;
}

export type AudioPreset = Settings["audioPreset"];

export const MAX_BOOST_DB = 12;

export const AUDIO_PRESETS: ReadonlyArray<{
  id: Exclude<AudioPreset, "custom">;
  label: string;
  hint: string;
  values: AudioValues;
}> = [
  {
    id: "voice",
    label: "Voice",
    get hint() {
      return t("Clearer speech: less rumble, more presence");
    },
    values: { bass: -3, treble: 4, compression: 0.4 },
  },
  {
    id: "bass",
    label: "Bass",
    get hint() {
      return t("Fuller low end for music and game sound");
    },
    values: { bass: 8, treble: 0, compression: 0.2 },
  },
  { id: "treble", label: "Treble", hint: "Brighter, sharper sound", values: { bass: 0, treble: 7, compression: 0.2 } },
  {
    id: "even",
    label: "Even",
    get hint() {
      return t("Smooths out loud and quiet parts without squashing the sound");
    },
    values: { bass: -2, treble: 1, compression: 0.55 },
  },
];

export const NO_CHANGE: AudioValues = { bass: 0, treble: 0, compression: 0 };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** What a preset (or the custom sliders) sets. */
export function audioValues(preset: AudioPreset, custom: AudioValues): AudioValues {
  if (preset === "custom") {
    return {
      bass: clamp(custom.bass, -MAX_BOOST_DB, MAX_BOOST_DB),
      treble: clamp(custom.treble, -MAX_BOOST_DB, MAX_BOOST_DB),
      compression: clamp(custom.compression, 0, 1),
    };
  }
  return AUDIO_PRESETS.find((p) => p.id === preset)?.values ?? NO_CHANGE;
}

export interface CompressorSettings {
  threshold: number;
  ratio: number;
  /** Gain after the compressor (dB) that gives back the loudness it took, less what bass and treble boosts need as headroom. */
  makeupDb: number;
}

/** The compressor for an amount 0–1: none at 0, steady at 1. Boosts leave room so a loud stream does not clip. */
export function compressorFor(values: AudioValues): CompressorSettings {
  const amount = clamp(values.compression, 0, 1);
  const threshold = -12 - 24 * amount;
  const ratio = 1 + 11 * amount;
  const makeup = -threshold * (1 - 1 / ratio) * 0.5;
  const headroom = 0.35 * Math.max(0, values.bass, values.treble);
  return { threshold: amount === 0 ? 0 : threshold, ratio, makeupDb: makeup - headroom };
}

const dbToGain = (db: number) => 10 ** (db / 20);

/**
 * The gain that stands in for the element's own volume and mute. Once a video is wired into Web Audio, WebKitGTK no longer applies
 * them to what is heard; elsewhere the engine still does, and applying them twice would be too quiet.
 */
export function elementGain(p: Platform, volume: number, muted: boolean): number {
  if (p !== "linux") return 1;
  return muted ? 0 : volume;
}

type Sound = Pick<HTMLMediaElement, "volume" | "muted">;

/** What the app last asked of `setMediaSound`, by player. */
const wantedSounds = new WeakMap<Sound, Partial<Sound>>();

/** One video's sound path: source → bass → treble → compressor → gain → volume → speakers. A video can only be wired once. */
class Chain {
  private readonly source: MediaElementAudioSourceNode;
  private connected = false;
  private readonly bass: BiquadFilterNode;
  private readonly treble: BiquadFilterNode;
  private readonly compressor: DynamicsCompressorNode;
  private readonly gain: GainNode;
  private readonly volume: GainNode;

  /** The shaped sound before the player's volume: a tap here still hears a muted player. */
  get output(): AudioNode {
    return this.gain;
  }

  constructor(
    readonly context: AudioContext,
    private readonly video: HTMLVideoElement,
  ) {
    this.source = context.createMediaElementSource(video);
    this.bass = context.createBiquadFilter();
    this.bass.type = "lowshelf";
    this.bass.frequency.value = 200;
    this.treble = context.createBiquadFilter();
    this.treble.type = "highshelf";
    this.treble.frequency.value = 3500;
    this.compressor = context.createDynamicsCompressor();
    this.compressor.knee.value = 24;
    this.compressor.attack.value = 0.01;
    this.compressor.release.value = 0.25;
    this.gain = context.createGain();
    this.volume = context.createGain();
    this.connect();
  }

  /** Wires the path to the speakers (again, after `disconnect`). */
  connect(): void {
    if (this.connected) return;
    this.connected = true;
    this.source
      .connect(this.bass)
      .connect(this.treble)
      .connect(this.compressor)
      .connect(this.gain)
      .connect(this.volume)
      .connect(this.context.destination);
    this.video.addEventListener("volumechange", this.followSound);
    this.followSound();
  }

  readonly followSound = (): void => {
    this.volume.gain.value = elementGain(platform, wantedSounds.get(this.video)?.volume ?? this.video.volume, isMediaMuted(this.video));
  };

  /** Unplugs every node so the audio graph no longer roots the (removed) video and stops running its DSP. */
  disconnect(): void {
    if (!this.connected) return;
    this.connected = false;
    this.video.removeEventListener("volumechange", this.followSound);
    for (const node of [this.source, this.bass, this.treble, this.compressor, this.gain, this.volume]) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected.
      }
    }
  }

  apply(values: AudioValues): void {
    const now = this.context.currentTime;
    const compressor = compressorFor(values);
    this.bass.gain.setTargetAtTime(values.bass, now, 0.03);
    this.treble.gain.setTargetAtTime(values.treble, now, 0.03);
    this.compressor.threshold.setTargetAtTime(compressor.threshold, now, 0.03);
    this.compressor.ratio.setTargetAtTime(compressor.ratio, now, 0.03);
    this.gain.gain.setTargetAtTime(dbToGain(compressor.makeupDb), now, 0.03);
  }
}

interface SuspendableContext {
  readonly state: AudioContextState;
  resume(): Promise<void>;
  suspend(): Promise<void>;
}

const IDLE_SUSPEND_MS = 2_000;

/**
 * Keeps the shared `AudioContext` running while at least one wired `<video>` is playing, and suspends it after a short
 * grace period once all wired players pause or unmount so PipeWire/PulseAudio does not hold an idle audio stream open.
 */
export class SharedAudioLifecycle {
  private readonly active = new Set<unknown>();
  private suspendTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly idleSuspendMs = IDLE_SUSPEND_MS) {}

  markActive(key: unknown, context: SuspendableContext): void {
    this.active.add(key);
    if (this.suspendTimer !== undefined) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = undefined;
    }
    if (context.state === "suspended") void context.resume().catch(() => undefined);
  }

  markIdle(key: unknown, context: SuspendableContext | null): void {
    this.active.delete(key);
    if (this.active.size > 0 || !context || this.suspendTimer !== undefined) return;
    this.suspendTimer = setTimeout(() => {
      this.suspendTimer = undefined;
      if (this.active.size === 0 && context.state === "running") void context.suspend().catch(() => undefined);
    }, this.idleSuspendMs);
  }
}

let shared: AudioContext | null = null;
const chains = new WeakMap<Sound, Chain>();
const lifecycle = new SharedAudioLifecycle();

/**
 * Sets a player's volume, its mute, or both. For every `<video>` that may get a sound path, instead of its own `volume` and `muted`:
 * WebKitGTK puts those of a wired video back to what they were before, so the path must be told what is wanted.
 */
export function setMediaSound(media: Sound, sound: Partial<Sound>): void {
  wantedSounds.set(media, { ...wantedSounds.get(media), ...sound });
  if (sound.volume !== undefined) media.volume = sound.volume;
  if (sound.muted !== undefined) media.muted = sound.muted;
  chains.get(media)?.followSound();
}

/** Whether the app muted this player; its element may say otherwise (see `setMediaSound`). */
export function isMediaMuted(media: Sound): boolean {
  return wantedSounds.get(media)?.muted ?? media.muted;
}

/** After a player unmounts, its video is let go if it really left the page (a handoff keeps it in the page). */
const RELEASE_CHECK_MS = 3_000;

function releaseIfGone(video: HTMLVideoElement): void {
  setTimeout(() => {
    if (video.isConnected) return;
    chains.get(video)?.disconnect();
  }, RELEASE_CHECK_MS);
}

function chainFor(video: HTMLVideoElement): Chain | null {
  const existing = chains.get(video);
  if (existing) {
    existing.connect();
    return existing;
  }
  try {
    shared ??= new AudioContext({ latencyHint: "playback" });
    const chain = new Chain(shared, video);
    chains.set(video, chain);
    return chain;
  } catch {
    return null;
  }
}

/**
 * Where to listen to what a video plays, for engines whose `captureStream` is missing: its sound path's context and last node before the
 * player's volume. The path is made if the enhancer has not yet (with no change to the sound), and is shared with playback, so a tap must only
 * connect from `output`, never alter or close them.
 */
export function audioTap(video: HTMLVideoElement): { context: AudioContext; output: AudioNode; release(): void } | null {
  const fresh = !chains.has(video);
  const chain = chainFor(video);
  if (!chain) return null;
  if (fresh) chain.apply(NO_CHANGE);
  // A context only runs after a gesture or once resumed; mark active so it stays running while the video plays.
  if (!video.paused) lifecycle.markActive(video, chain.context);
  else if (chain.context.state === "suspended") void chain.context.resume().catch(() => undefined);
  return {
    context: chain.context,
    output: chain.output,
    release: () => {
      if (video.paused) lifecycle.markIdle(video, chain.context);
      releaseIfGone(video);
    },
  };
}

/**
 * Shapes a player's sound by the audio settings. The sound only goes through the filters once the enhancer has been on
 * (a video cannot be unplugged again, so afterwards "off" is a path that changes nothing).
 */
export function useAudioEnhancer(video: HTMLVideoElement | null): void {
  const on = useSettings((s) => s.audioOn);
  const preset = useSettings((s) => s.audioPreset);
  const bass = useSettings((s) => s.audioBass);
  const treble = useSettings((s) => s.audioTreble);
  const compression = useSettings((s) => s.audioCompression);

  useEffect(() => {
    if (!video) return;
    const values = on ? audioValues(preset, { bass, treble, compression }) : null;
    const chain = values ? chainFor(video) : (chains.get(video) ?? null);
    if (!chain) return;
    // A remounted player may get back a video whose path was unplugged after it left the page: plug it in or it plays silent.
    chain.connect();
    chain.apply(values ?? NO_CHANGE);
    if (!video.paused) lifecycle.markActive(video, chain.context);
  }, [video, on, preset, bass, treble, compression]);

  // Track play/pause/unmount for any wired video (whether wired by the enhancer or by Shazam's `audioTap`) so the
  // shared AudioContext suspends when no stream is playing.
  useEffect(() => {
    if (!video) return;
    const onActive = () => {
      const chain = chains.get(video);
      if (chain) lifecycle.markActive(video, chain.context);
    };
    const onIdle = () => {
      const chain = chains.get(video);
      if (chain) lifecycle.markIdle(video, chain.context);
    };
    const onVolume = () => {
      if (!video.paused) onActive();
    };
    video.addEventListener("play", onActive);
    video.addEventListener("playing", onActive);
    video.addEventListener("volumechange", onVolume);
    video.addEventListener("pause", onIdle);
    video.addEventListener("ended", onIdle);
    return () => {
      video.removeEventListener("play", onActive);
      video.removeEventListener("playing", onActive);
      video.removeEventListener("volumechange", onVolume);
      video.removeEventListener("pause", onIdle);
      video.removeEventListener("ended", onIdle);
      lifecycle.markIdle(video, shared);
      if (chains.has(video)) releaseIfGone(video);
    };
  }, [video]);
}

/** What the native player's filter chain gets for `values`: the same shelves and compressor as the Web Audio path. */
export function nativeAudioShape(values: AudioValues): NativeAudioShape {
  const compressor = compressorFor(values);
  return {
    bass: values.bass,
    treble: values.treble,
    threshold: compressor.threshold,
    ratio: compressor.ratio,
    makeupDb: compressor.makeupDb,
  };
}

/** Slider drags are sent this long after the last move: each change rebuilds mpv's audio chain (a short gap in the sound). */
const NATIVE_SEND_DELAY_MS = 150;

/**
 * The enhancer for the native player (Linux, mpv: no `<video>` for Web Audio to wire): the settings become mpv's audio filters.
 * Off removes them, so unlike the Web Audio path it leaves the sound exactly as it was.
 */
export function useNativeAudioEnhancer(player: { setAudio(shape: NativeAudioShape | null): void } | null): void {
  const on = useSettings((s) => s.audioOn);
  const preset = useSettings((s) => s.audioPreset);
  const bass = useSettings((s) => s.audioBass);
  const treble = useSettings((s) => s.audioTreble);
  const compression = useSettings((s) => s.audioCompression);
  const sent = useRef<string | null>(null);

  useEffect(() => {
    sent.current = null;
  }, [player]);

  useEffect(() => {
    if (!player) return;
    const shape = on ? nativeAudioShape(audioValues(preset, { bass, treble, compression })) : null;
    const key = JSON.stringify(shape);
    if (key === sent.current) return;
    // The first send for a player (and turning it on or off) goes at once; only slider moves wait.
    const delay = sent.current === null || (sent.current === "null") !== (shape === null) ? 0 : NATIVE_SEND_DELAY_MS;
    const timer = setTimeout(() => {
      sent.current = key;
      player.setAudio(shape);
    }, delay);
    return () => clearTimeout(timer);
  }, [player, on, preset, bass, treble, compression]);
}

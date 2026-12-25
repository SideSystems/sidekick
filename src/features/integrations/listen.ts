import { KickError } from "@/kick/errors";
import { downsample, peakOfPcm16, recognizeSong, toPcm16, type RecognizedSong } from "@/kick/thirdParty/shazam";
import { logInfo, logToFile } from "@/lib/logger";
import { audioTap } from "@/features/player/audioEnhancer";
import type { HeardPlayer } from "@/features/player/nativePlayerHandle";
import { t } from "@/i18n";

/** Shazam's fingerprint covers 12 seconds at most. */
export const LISTEN_SECONDS = 12;
/** It asks after this much audio, and again with more each time it draws a blank: a clear song is known early. Shazam answers HTTP 429 to a fourth request within about 12 s. */
const ATTEMPTS_AT_SECONDS = [4, 8, LISTEN_SECONDS];
/** A player that knows what it played is asked about at once, and again when enough of what it plays is new. */
const REQUESTS = 3;
const BETWEEN_REQUESTS_MS = 6_000;
/** Less than this is not worth a request: the player has just started, or gone elsewhere. */
const MIN_SECONDS = 4;
const RETRY_MS = 1_000;
/** No more than `REQUESTS` within this long, also over several listenings: Shazam would refuse for a minute. */
const REQUESTS_WINDOW_MS = 12_000;
const SAMPLE_RATE = 16_000;
/** Quieter than this the clip is silence (muted player, or nothing playing). */
const SILENCE = 0.002;

/** An intersection, because newer DOM typings declare `captureStream` as always present. */
type CapturingVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
};

/** What can be listened to: a `<video>`, or a player that hands out what it just played. */
export type SongSource = HTMLVideoElement | HeardPlayer;

export class ListenError extends Error {}

/** Records what the stream's player plays, as the 16 kHz mono audio the fingerprint needs, until `stop`. */
function startRecording(video: CapturingVideo) {
  const chunks: Float32Array[] = [];
  const waiting: Array<{ samples: number; resolve: () => void }> = [];
  let samples = 0;
  const push = (chunk: Float32Array) => {
    chunks.push(chunk);
    samples += chunk.length;
    for (const w of waiting.filter((x) => samples >= x.samples)) {
      waiting.splice(waiting.indexOf(w), 1);
      w.resolve();
    }
  };
  let stop: () => void;
  if (video.captureStream) {
    const stream = video.captureStream();
    const tracks = stream.getAudioTracks();
    if (tracks.length === 0) {
      stream.getTracks().forEach((track) => track.stop());
      throw new ListenError(t("There is no sound to listen to yet."));
    }
    const context = new AudioContext({ sampleRate: SAMPLE_RATE });
    const source = context.createMediaStreamSource(new MediaStream(tracks));
    // A script processor is deprecated but needs no extra script file, which the app's CSP would have to allow.
    const processor = context.createScriptProcessor(4096, 1, 1);
    // Its output stays silent: the processor is only wired to the destination so that it keeps running.
    processor.onaudioprocess = (event) => push(new Float32Array(event.inputBuffer.getChannelData(0)));
    source.connect(processor);
    processor.connect(context.destination);
    stop = () => {
      processor.onaudioprocess = null;
      source.disconnect();
      processor.disconnect();
      // The captured stream holds video and audio taps on the live player until its tracks stop.
      stream.getTracks().forEach((track) => track.stop());
      void context.close();
    };
  } else {
    // WebKitGTK has no captureStream: listen in on the player's own audio graph instead, at its sample rate.
    const tap = audioTap(video);
    if (!tap) throw new ListenError(t("There is no sound to listen to yet."));
    const processor = tap.context.createScriptProcessor(4096, 1, 1);
    // The output buffer is left untouched (silent), so the processor adds nothing to what is heard.
    processor.onaudioprocess = (event) =>
      push(downsample(new Float32Array(event.inputBuffer.getChannelData(0)), tap.context.sampleRate, SAMPLE_RATE));
    tap.output.connect(processor);
    processor.connect(tap.context.destination);
    // The context is shared with playback: only this listener's own nodes come out.
    stop = () => {
      processor.onaudioprocess = null;
      tap.output.disconnect(processor);
      processor.disconnect();
      tap.release();
    };
  }
  return {
    /** Resolves once the recording holds `seconds` of audio. */
    reached: (seconds: number) =>
      samples >= seconds * SAMPLE_RATE
        ? Promise.resolve()
        : new Promise<void>((resolve) => waiting.push({ samples: seconds * SAMPLE_RATE, resolve })),
    /** What has been heard so far. */
    heard: () => chunks.slice(),
    stop,
  };
}

/** Settles as `promise` does, or rejects as soon as the listening is cancelled. */
type OrCancelled = <T>(promise: Promise<T>) => Promise<T>;

function wait(ms: number, orCancelled: OrCancelled): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return orCancelled(new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))).finally(() => clearTimeout(timer));
}

/** What a `<video>` plays from now on: a longer clip each time. */
async function* recordedClips(video: HTMLVideoElement, orCancelled: OrCancelled): AsyncGenerator<Uint8Array> {
  const recording = startRecording(video);
  try {
    for (const seconds of ATTEMPTS_AT_SECONDS) {
      await orCancelled(recording.reached(seconds));
      yield toPcm16(recording.heard());
    }
  } finally {
    recording.stop();
  }
}

/** When the last requests were sent (ms), oldest first. */
let requestTimes: number[] = [];

/** Until another request may be sent. */
async function requestAllowed(orCancelled: OrCancelled): Promise<void> {
  const oldest = requestTimes.length < REQUESTS ? undefined : requestTimes[0];
  const left = oldest === undefined ? 0 : oldest + REQUESTS_WINDOW_MS - Date.now();
  if (left > 0) await wait(left, orCancelled);
}

/** What a player has just played: the last seconds, a while later again. */
async function* heardClips(player: HeardPlayer, orCancelled: OrCancelled): AsyncGenerator<Uint8Array> {
  for (let request = 0; request < REQUESTS; request++) {
    if (request > 0) await wait(BETWEEN_REQUESTS_MS, orCancelled);
    await requestAllowed(orCancelled);
    yield await enoughHeard(player, orCancelled);
  }
}

async function enoughHeard(player: HeardPlayer, orCancelled: OrCancelled): Promise<Uint8Array> {
  for (let waited = 0; waited < LISTEN_SECONDS * 1000; waited += RETRY_MS) {
    // The backend refuses while a source opens, which is over in a moment.
    const refused = (error: unknown) => {
      logInfo(`shazam: nothing heard yet: ${error instanceof Error ? error.message : String(error)}`);
      return new Uint8Array();
    };
    const pcm = await orCancelled(player.lastSeconds(LISTEN_SECONDS).catch(refused));
    if (secondsOf(pcm) >= MIN_SECONDS) return pcm;
    await wait(RETRY_MS, orCancelled);
  }
  throw new ListenError(t("There is no sound to listen to yet."));
}

const secondsOf = (pcm: Uint8Array) => pcm.length / 2 / SAMPLE_RATE;

/**
 * Listens to what a player plays (live, a recording or a clip) and asks Shazam what plays, up to three times while it does not
 * know. Null when it never does.
 */
export async function listenForSong(signal: AbortSignal, source: SongSource): Promise<RecognizedSong | null> {
  const isPaused = "lastSeconds" in source ? source.staysPaused : source.paused;
  if (isPaused) throw new ListenError(t("Play it first."));
  logInfo(`shazam: listening, up to ${LISTEN_SECONDS} s`);
  const cancelled = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(new ListenError("Cancelled.")), { once: true }),
  );
  cancelled.catch(() => undefined);
  const orCancelled: OrCancelled = (promise) => Promise.race([promise, cancelled]);
  for await (const pcm of "lastSeconds" in source ? heardClips(source, orCancelled) : recordedClips(source, orCancelled)) {
    const heard = `${secondsOf(pcm).toFixed(1)} s`;
    const peak = peakOfPcm16(pcm);
    logInfo(`shazam: heard ${heard}, loudest sample ${peak.toFixed(3)}`);
    if (peak < SILENCE) {
      logToFile("warn", "shazam: the recording is silent, nothing sent");
      throw new ListenError(t("Heard nothing: is it muted?"));
    }
    requestTimes = [...requestTimes, Date.now()].slice(-REQUESTS);
    const song = await orCancelled(recognizeSong(pcm)).catch((error: unknown) => {
      if (error instanceof KickError && error.status === 429)
        throw new ListenError(t("Shazam says too many requests. Wait a minute and try again."));
      throw error;
    });
    if (song) {
      logInfo(`shazam: ${song.artist} - ${song.title}, from ${heard}`);
      return song;
    }
    logInfo(`shazam: no match in ${heard}`);
  }
  return null;
}

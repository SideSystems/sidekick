import { KickError } from "@/kick/errors";
import { downsample, peakOf, recognizeSong, toPcm16, type RecognizedSong } from "@/kick/thirdParty/shazam";
import { logInfo, logToFile } from "@/lib/logger";
import { audioTap } from "@/features/player/audioEnhancer";
import { frontPlayerNode } from "@/features/player/miniPlayer";
import { t } from "@/i18n";

/** Shazam's fingerprint covers 12 seconds at most. */
export const LISTEN_SECONDS = 12;
/** It asks after this much audio, and again with more each time it draws a blank: a clear song is known early. Shazam answers HTTP 429 to a fourth request within about 12 s. */
const ATTEMPTS_AT_SECONDS = [4, 8, LISTEN_SECONDS];
const SAMPLE_RATE = 16_000;
/** Quieter than this the clip is silence (muted player, or nothing playing). */
const SILENCE = 0.002;

/** An intersection, because newer DOM typings declare `captureStream` as always present. */
type CapturingVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
};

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

/**
 * Listens to what a player plays (the live player by default, or the `source` video of a recording or a clip) and asks Shazam what
 * plays, with more audio each time it does not know. Null when it never does.
 */
export async function listenForSong(signal: AbortSignal, source?: HTMLVideoElement | null): Promise<RecognizedSong | null> {
  const video = source ?? frontPlayerNode()?.querySelector("video") ?? null;
  if (!video) throw new ListenError(t("The player is not ready."));
  if (video.paused) throw new ListenError(t("Play it first."));
  logInfo(`shazam: listening, up to ${LISTEN_SECONDS} s`);
  const recording = startRecording(video);
  const cancelled = new Promise<never>((_, reject) =>
    signal.addEventListener("abort", () => reject(new ListenError("Cancelled.")), { once: true }),
  );
  cancelled.catch(() => undefined);
  try {
    for (const seconds of ATTEMPTS_AT_SECONDS) {
      await Promise.race([recording.reached(seconds), cancelled]);
      const chunks = recording.heard();
      const peak = peakOf(chunks);
      logInfo(`shazam: heard ${seconds} s (${chunks.length} chunks), loudest sample ${peak.toFixed(3)}`);
      if (peak < SILENCE) {
        logToFile("warn", "shazam: the recording is silent, nothing sent");
        throw new ListenError(t("Heard nothing: is it muted?"));
      }
      const song = await Promise.race([recognizeSong(toPcm16(chunks)), cancelled]).catch((error: unknown) => {
        if (error instanceof KickError && error.status === 429)
          throw new ListenError(t("Shazam says too many requests. Wait a minute and try again."));
        throw error;
      });
      if (song) {
        logInfo(`shazam: ${song.artist} - ${song.title}, after ${seconds} s`);
        return song;
      }
      logInfo(`shazam: no match after ${seconds} s`);
    }
    return null;
  } finally {
    recording.stop();
  }
}

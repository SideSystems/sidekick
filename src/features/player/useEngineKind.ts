import { useCallback, useEffect, useState } from "react";
import { isMainWindow } from "@/app/openInApp";
import { useSettings } from "@/features/settings/settings";
import { platform } from "@/lib/platform";
import { chooseEngine, engineKnownNow, markNativePlayerFailed, nativePlayerAvailable, type EngineKind } from "./engineChoice";

/**
 * Whom a refused open concerns: `"player"` when every place for a native player is taken (the backend's `Players::admit`), so this
 * one plays through hls.js; `"source"` for the rest, such as an address that has run out.
 */
export function openFailure(message: string): "player" | "source" {
  return message.endsWith("players are open already") ? "player" : "source";
}

/**
 * Which engine plays a live stream: read once per stream load (the setting applies to the next one); null while the backend is
 * asked whether the native player can run (`many`: beside others, as a multistream's tiles). `giveUp` moves this player to hls.js, with `"session"` every later one too.
 * `taken`: the engine taken over from another player, whatever would be chosen now.
 */
export function useEngineKind(
  isKick: boolean,
  many = false,
  taken: EngineKind | null = null,
): { kind: EngineKind | null; giveUp(scope: "player" | "session"): void } {
  // Native players belong to the main window.
  const [mayBeNative] = useState(() => isKick && isMainWindow());
  const [kind, setKind] = useState<EngineKind | null>(
    () => taken ?? engineKnownNow({ platform, isKick: mayBeNative, setting: useSettings.getState().videoEngine, many }),
  );
  useEffect(() => {
    if (kind !== null) return;
    let cancelled = false;
    void nativePlayerAvailable(many).then((nativeAvailable) => {
      if (cancelled) return;
      setKind(chooseEngine({ platform, isKick: mayBeNative, nativeAvailable, setting: useSettings.getState().videoEngine }));
    });
    return () => {
      cancelled = true;
    };
  }, [kind, mayBeNative, many]);
  const giveUp = useCallback((scope: "player" | "session") => {
    if (scope === "session") markNativePlayerFailed();
    setKind("hls");
  }, []);
  return { kind, giveUp };
}

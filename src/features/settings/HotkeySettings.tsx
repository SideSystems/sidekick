import { useEffect, useState } from "react";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/Button";
import {
  comboOf,
  HOTKEYS,
  hotkeyOf,
  hotkeyParts,
  isReservedHotkey,
  resetHotkeys,
  setHotkey,
  useHotkey,
  type HotkeyId,
} from "@/app/hotkeys";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { Section } from "./controls";
import { useSettings } from "./settings";

const GROUPS = [
  { title: "Player", hint: "They work while you point at the video. Space always plays and pauses, the arrows change volume and time." },
  { title: "App", hint: "Moderator dashboard: the channel you are watching if you moderate it, otherwise your own. Again takes you back." },
  { title: "Pages", hint: null },
] as const;

const ICON =
  "flex size-6 items-center justify-center rounded-md text-fog transition-colors duration-150 hover:bg-hover hover:text-paper disabled:invisible";

/** The app's shortcuts, each with its keys to change. */
export function HotkeySettings() {
  const [recording, setRecording] = useState<HotkeyId | null>(null);
  const [notice, setNotice] = useState<{ id: HotkeyId; text: string } | null>(null);
  const changed = useSettings((s) => Object.keys(s.hotkeys).length > 0);

  const assign = (id: HotkeyId, keys: string | null) => {
    const taken = setHotkey(id, keys);
    const loser = HOTKEYS.find((h) => h.id === taken);
    setNotice(loser ? { id, text: t("Taken from “{action}”, which has no shortcut now.", { action: t(loser.label) }) } : null);
  };

  useEffect(() => {
    if (!recording) return;
    // First in line and alone: the pressed keys must not do what they usually do.
    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      const keys = comboOf(event);
      if (keys === null) return;
      if (keys !== "Escape" && isReservedHotkey(keys)) {
        setNotice({ id: recording, text: t("{keys} has a fixed meaning. Try other keys.", { keys: hotkeyParts(keys).join("+") }) });
        return;
      }
      if (keys !== "Escape") assign(recording, keys);
      else setNotice(null);
      setRecording(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recording]);

  return (
    <>
      {GROUPS.map(({ title, hint }) => (
        <Section key={title} title={title}>
          {hint && <p className="-mt-2 text-2xs leading-snug text-fog">{t(hint)}</p>}
          {HOTKEYS.filter((h) => h.group === title).map(({ id, label, keys }) => (
            <Row
              key={id}
              id={id}
              label={t(label)}
              original={keys}
              recording={recording === id}
              notice={notice?.id === id ? notice.text : null}
              onRecord={(on) => {
                setRecording(on ? id : null);
                setNotice(null);
              }}
              onAssign={(next) => assign(id, next)}
            />
          ))}
        </Section>
      ))}
      {changed && (
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          onClick={() => {
            resetHotkeys();
            setNotice(null);
          }}
        >
          {t("Restore all shortcuts")}
        </Button>
      )}
    </>
  );
}

function Row({
  id,
  label,
  original,
  recording,
  notice,
  onRecord,
  onAssign,
}: {
  id: HotkeyId;
  label: string;
  original: string;
  recording: boolean;
  notice: string | null;
  onRecord(on: boolean): void;
  onAssign(keys: string | null): void;
}) {
  const keys = useHotkey(id);
  const changed = useSettings((s) => hotkeyOf(id, s.hotkeys) !== original);
  return (
    <div className="flex items-center justify-between gap-x-4 text-[0.8125rem] text-mist">
      <span className="flex min-w-0 flex-col gap-0.5">
        {label}
        <span role="status" className="text-2xs leading-snug text-amber empty:hidden">
          {notice}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          disabled={!changed}
          onClick={() => onAssign(original)}
          aria-label={t("Restore the original shortcut: {action}", { action: label })}
          title={t("Restore the original: {keys}", { keys: hotkeyParts(original).join("+") })}
          className={ICON}
        >
          <RotateCcw className="size-3.5" />
        </button>
        <button
          type="button"
          disabled={keys === null}
          onClick={() => onAssign(null)}
          aria-label={t("Remove the shortcut: {action}", { action: label })}
          title={t("Remove the shortcut")}
          className={ICON}
        >
          <X className="size-3.5" />
        </button>
        <button
          type="button"
          // Esc cancels the recording and leaves the dialog open.
          data-escape-layer={recording || undefined}
          onClick={() => onRecord(!recording)}
          onBlur={() => recording && onRecord(false)}
          aria-label={t("Change the shortcut: {action}", { action: label })}
          className={cn(
            "flex h-8 min-w-28 items-center justify-center gap-1 rounded-lg bg-ink px-2 ring-1 transition-colors duration-150",
            recording ? "text-2xs text-signal ring-signal-line" : "ring-white/[0.07] hover:ring-white/20",
          )}
        >
          {recording ? (
            t("Press the keys…")
          ) : keys === null ? (
            <span className="text-2xs text-fog">{t("No shortcut")}</span>
          ) : (
            hotkeyParts(keys).map((key) => (
              <kbd
                key={key}
                className="min-w-6 rounded-md border border-seam-strong bg-raised px-1.5 py-0.5 text-center font-mono text-2xs text-paper"
              >
                {key}
              </kbd>
            ))
          )}
        </button>
      </span>
    </div>
  );
}

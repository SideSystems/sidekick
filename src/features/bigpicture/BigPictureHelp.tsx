import { useEffect, useState } from "react";
import { Keyboard } from "lucide-react";
import { cn } from "@/lib/cn";
import { Section } from "@/features/settings/controls";
import { bigPictureActive } from "./bigPicture";
import { t } from "@/i18n";

type Shortcut = readonly [keys: readonly string[], label: string];

/** Every key Big Picture answers to, by where it counts. The player's help and the settings page both read this. */
export const BIG_PICTURE_SHORTCUTS: readonly { group: string; keys: readonly Shortcut[] }[] = [
  {
    get group() {
      return t("Moving around");
    },
    keys: [
      [["←", "↑", "→", "↓"], "Move between tiles, buttons and messages"],
      [["Enter"], "Open or press what is selected"],
      [["Esc"], "Back, or close what is open"],
      [["Backspace"], "Back"],
      [["Q"], "Previous tab"],
      [["E"], "Next tab"],
      [["Ctrl", "K"], "Search"],
      [["Tab"], "On a stream: jump between the video and the chat"],
      [["I"], "On a stream: channel info, videos and clips"],
      [["Ctrl", "Shift", "B"], "Leave Big Picture"],
      [["F11"], "Fullscreen window on or off"],
    ],
  },
  {
    group: "Player",
    keys: [
      [["Space"], "Play or pause"],
      [["K"], "Play or pause"],
      [["←", "→"], "Back or forward in time; the longer you hold, the bigger the steps"],
      [["↑"], "From the video: the timeline, then the top bar. ↓ goes back"],
      [["Ctrl", "↑", "↓"], "Volume up or down"],
      [["Ctrl", "←", "→"], "Back or forward in time, wherever the focus is"],
      [["M"], "Mute"],
      [["F"], "Fullscreen video"],
      [["T"], "Theatre mode"],
      [["Alt", "C"], "Chat over the video (fullscreen)"],
      [["H"], "This help"],
    ],
  },
  {
    group: "Chat",
    keys: [
      [["↑", "↓"], "Between messages"],
      [["Ctrl", "L"], "Write a message"],
      [["Esc"], "From the message box: back to the messages"],
    ],
  },
];

function Keys({ combo, className }: { combo: readonly string[]; className?: string }) {
  return (
    <span className={cn("flex shrink-0 gap-1", className)}>
      {combo.map((key) => (
        <kbd
          key={key}
          className="min-w-6 rounded-md bg-white/10 px-1.5 py-0.5 text-center font-mono text-2xs text-paper shadow-[0_1px_0_rgb(255_255_255/0.12)]"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}

/** The settings page: all the keys, in groups. */
export function BigPictureShortcuts() {
  return BIG_PICTURE_SHORTCUTS.map(({ group, keys }) => (
    <Section key={group} title={group}>
      {keys.map(([combo, label]) => (
        <div
          key={`${combo.join("+")}${label}`}
          className="flex items-center justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist @max-2xl:flex-wrap"
        >
          {t(label)}
          <Keys combo={combo} />
        </div>
      ))}
    </Section>
  ));
}

/**
 * The help button among the player's buttons (Big Picture only). It opens the player's keys over the video; H does the same from the
 * keyboard, and Esc or H closes it.
 */
export function PlayerHelp({ buttonClass, onMenuOpenChange }: { buttonClass: string; onMenuOpenChange(open: boolean): void }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    onMenuOpenChange(open);
  }, [open, onMenuOpenChange]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey || !bigPictureActive()) return;
      const target = event.target;
      const typing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (event.key === "Escape" && open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
      } else if ((event.key.toLowerCase() === "h" || event.key === "?") && !typing) {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  const player = BIG_PICTURE_SHORTCUTS.find((g) => g.group === "Player")!;
  return (
    <div className="relative">
      <button
        type="button"
        className={cn(buttonClass, open && "text-signal")}
        aria-label={t("Controls help")}
        aria-expanded={open}
        title={t("Controls (H)")}
        onClick={() => setOpen(!open)}
      >
        <Keyboard className="size-[18px]" />
      </button>
      {open && (
        <div data-player-popout data-escape-layer aria-label={t("Controls")} className="absolute right-0 bottom-11 w-[44rem] max-w-[90vw]">
          <div className="flex flex-col gap-4 p-7">
            <h3 className="text-2xl font-bold text-paper">{t("Controls")}</h3>
            <div className="flex flex-col gap-3.5">
              {player.keys.map(([combo, label]) => (
                <div key={`${combo.join("+")}${label}`} className="flex items-center justify-between gap-6 text-lg text-mist">
                  <span className="min-w-0">{t(label)}</span>
                  <Keys combo={combo} className="[&_kbd]:min-w-9 [&_kbd]:rounded-lg [&_kbd]:px-2.5 [&_kbd]:py-1 [&_kbd]:text-base" />
                </div>
              ))}
            </div>
            <p className="text-sm text-fog">{t("All keys are also in Settings → Big Picture → Controls.")}</p>
          </div>
        </div>
      )}
    </div>
  );
}

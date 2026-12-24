import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { emoteKey, SOURCE_LABELS } from "@/kick/emotes";
import { EmotePicture } from "@/features/emotes/EmoteImage";
import { useSettings } from "@/features/settings/settings";
import { CommandChips, replyPreview } from "@/features/integrations/CommandsButton";
import type { ChannelCommand } from "@/kick/thirdParty/botCommands";
import type { CommandUsageView } from "../modCommands";
import { t } from "@/i18n";
import type { CommandHelpEntry, Completion } from "./completion";

/** The completion list above the composer. Mouse down keeps the textarea focused. */
export function Suggestions({ completion, onAccept }: { completion: Completion; onAccept(index: number): void }) {
  const { target, emotes, users, index } = completion;
  const tabCycles = useSettings((s) => s.suggestionKeys) === "tab";
  const listRef = useRef<HTMLUListElement>(null);
  // The arrows and Tab move through a long list: keep the chosen row in view.
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index]);
  return (
    <ul
      ref={listRef}
      role="listbox"
      aria-label={target.kind === "emote" ? t("Emotes") : t("Chatters")}
      className="absolute inset-x-0 bottom-full mb-2 max-h-72 overflow-y-auto overscroll-contain rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      {target.kind === "emote"
        ? emotes.map((emote, i) => (
            <li key={emoteKey(emote)} role="option" aria-selected={i === index}>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => onAccept(i)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-2 py-1 text-left",
                  i === index ? "bg-signal-soft text-paper" : "text-mist hover:bg-hover",
                )}
              >
                <span className="flex h-7 w-9 shrink-0 items-center justify-center">
                  <EmotePicture url={emote.url} alt="" box={{ width: 36, height: 28 }} className="max-h-7 max-w-9 object-contain" />
                </span>
                <span className="min-w-0 flex-1 truncate text-xs font-medium">{emote.name}</span>
                <span className="shrink-0 text-[0.625rem] text-fog">{SOURCE_LABELS[emote.source]}</span>
              </button>
            </li>
          ))
        : users.map((user, i) => (
            <li key={user} role="option" aria-selected={i === index}>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => onAccept(i)}
                className={cn(
                  "flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium",
                  i === index ? "bg-signal-soft text-paper" : "text-mist hover:bg-hover",
                )}
              >
                {target.plain ? "" : "@"}
                {user}
              </button>
            </li>
          ))}
      <li aria-hidden className="px-2.5 pt-1 pb-0.5 text-[0.625rem] text-fog">
        {tabCycles ? t("Tab to choose · Enter to insert · Esc to close") : t("↑↓ to choose · Tab or Enter to insert · Esc to close")}
      </li>
    </ul>
  );
}

/** A command with its name typed: how it is written, the argument being typed marked, and what it does. */
export function CommandUsage({
  usage,
  presets,
  active,
  onPick,
}: {
  usage: CommandUsageView;
  presets: readonly string[];
  /** The usual value chosen with Tab or the arrows; -1 for none. */
  active: number;
  onPick(value: string): void;
}) {
  return (
    <div
      role="status"
      aria-label={t("How to use /{name}", { name: usage.name })}
      className="absolute inset-x-0 bottom-full mb-2 rounded-xl border border-seam-strong bg-graphite px-3 py-2 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      {/* What goes in the argument being typed, as in a Discord command; the pills in the box show where it is. */}
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs">
        {usage.param ? (
          <>
            <span className="font-semibold text-paper">{usage.param.name}</span>
            <span className="text-fog">{usage.param.about}</span>
          </>
        ) : (
          <span className="font-mono font-semibold text-paper">/{usage.name}</span>
        )}
      </p>
      <p className="mt-1 text-2xs text-fog">
        <span className="font-mono">/{usage.name}</span> · {usage.about}
      </p>
      {presets.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1" role="group" aria-label={t("Usual values")}>
          {presets.map((preset, i) => (
            <button
              key={preset}
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => onPick(preset)}
              className={cn(
                "rounded-md px-2 py-0.5 font-mono text-xs transition-[background-color,transform] duration-150 hover:bg-signal-soft hover:text-signal active:scale-[0.97]",
                i === active ? "bg-signal-soft text-signal" : "bg-white/[0.07] text-paper",
              )}
            >
              {preset}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Typing "/": the commands that fit, chosen like emotes: the arrows or Tab move, Tab or Enter take one. */
export function CommandHelp({
  commands,
  index,
  onAccept,
}: {
  commands: readonly CommandHelpEntry[];
  index: number;
  onAccept(index: number): void;
}) {
  const tabCycles = useSettings((s) => s.suggestionKeys) === "tab";
  return (
    <ul
      role="listbox"
      aria-label={t("Commands")}
      className="absolute inset-x-0 bottom-full mb-2 overflow-hidden rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      {commands.map((c, i) => (
        <li key={c.name} role="option" aria-selected={i === index}>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => onAccept(i)}
            className={cn(
              "flex w-full flex-col items-start rounded-lg px-2.5 py-1.5 text-left",
              i === index ? "bg-signal-soft text-paper" : "text-mist hover:bg-hover",
            )}
          >
            <span className="font-mono text-xs font-medium text-paper">{c.usage}</span>
            <span className="text-2xs text-fog">{c.about}</span>
          </button>
        </li>
      ))}
      <li aria-hidden className="px-2.5 pt-1 pb-0.5 text-[0.625rem] text-fog">
        {tabCycles ? t("Tab to choose · Enter to insert · Esc to close") : t("↑↓ to choose · Tab or Enter to insert · Esc to close")}
      </li>
    </ul>
  );
}

/** Typing "!": the channel's bot commands that fit, with what each answers; chosen like emotes. */
export function BotSuggestions({
  commands,
  index,
  onAccept,
}: {
  commands: readonly ChannelCommand[];
  index: number;
  onAccept(index: number): void;
}) {
  const tabCycles = useSettings((s) => s.suggestionKeys) === "tab";
  return (
    <ul
      role="listbox"
      aria-label={t("Bot commands")}
      className="absolute inset-x-0 bottom-full mb-2 overflow-hidden rounded-xl border border-seam-strong bg-graphite p-1 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_120ms_var(--ease-out-quick)]"
    >
      {commands.map((c, i) => {
        const { text, full } = replyPreview(c);
        return (
          <li key={c.name} role="option" aria-selected={i === index}>
            <button
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => onAccept(i)}
              className={cn(
                "flex w-full flex-col items-start gap-0.5 rounded-lg px-2.5 py-1.5 text-left",
                i === index ? "bg-signal-soft text-paper" : "text-mist hover:bg-hover",
              )}
            >
              <span className="flex w-full items-center gap-1.5">
                <span className="font-mono text-xs font-medium text-paper">!{c.name}</span>
                <span className="ml-auto" />
                <CommandChips command={c} />
              </span>
              {text && (
                <span className="w-full truncate text-2xs text-fog" title={full}>
                  {text}
                </span>
              )}
            </button>
          </li>
        );
      })}
      <li aria-hidden className="px-2.5 pt-1 pb-0.5 text-[0.625rem] text-fog">
        {tabCycles ? t("Tab to choose · Enter to insert · Esc to close") : t("↑↓ to choose · Tab or Enter to insert · Esc to close")}
      </li>
    </ul>
  );
}

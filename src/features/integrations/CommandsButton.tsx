import { useEffect, useMemo, useRef, useState } from "react";
import { Shield } from "lucide-react";
import { Bot } from "@/components/animate-ui/icons/bot";
import { RefreshCw } from "@/components/animate-ui/icons/refresh-cw";
import { Search } from "@/components/animate-ui/icons/search";
import { Star } from "@/components/animate-ui/icons/star";
import { cn } from "@/lib/cn";
import { insertIntoComposer, sendThroughComposer } from "@/features/chat/composerBus";
import { toggleFavoriteCommand, useChatPrefs } from "@/features/chat/chatPrefs";
import {
  describeReply,
  SOURCE_NAMES,
  SOURCE_SHORT,
  truncate,
  type ChannelCommand,
  type CommandSource,
} from "@/kick/thirdParty/botCommands";
import type { BotCommands } from "./useBotCommands";
import { t } from "@/i18n";

type Filter = "all" | "favorites" | CommandSource;

/** How a command's source, cost and cooldown read in its row. */
export function CommandChips({ command }: { command: ChannelCommand }) {
  const chip = "shrink-0 rounded bg-white/[0.07] px-1 py-px font-mono text-[0.625rem] leading-4 text-fog";
  return (
    <span className="flex shrink-0 items-center gap-1">
      {command.modOnly && <Shield className="size-3 text-signal" aria-label={t("Moderators only")} />}
      {command.cost !== null && (
        <span className={cn(chip, "text-amber")}>
          {command.cost} {t("pts")}
        </span>
      )}
      {command.cooldownS !== null && <span className={chip}>{command.cooldownS}s</span>}
      {command.sources.map((source) => (
        <span key={source} className={chip} title={SOURCE_NAMES[source]}>
          {SOURCE_SHORT[source]}
        </span>
      ))}
    </span>
  );
}

/** What a command answers, made readable and cut; the whole of it is the tooltip when it was cut. */
export function replyPreview(command: ChannelCommand): { text: string; full: string | undefined } {
  const readable = describeReply(command.reply);
  const { text, cut } = truncate(readable);
  return { text, full: cut ? readable : undefined };
}

/**
 * The channel's bot commands (StreamElements, Botrix, botti2K), after the emote button: click puts the command in the message (many
 * take arguments), Shift+click sends it. A star keeps a command at the top of this channel's list.
 */
export function CommandsButton({ slug, bots }: { slug: string; bots: BotCommands }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const starred = useChatPrefs((s) => s.favoriteCommands[slug.toLowerCase()]);
  const favorites = useMemo(() => new Set(starred ?? []), [starred]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!panelRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const sources = useMemo(() => [...new Set(bots.commands.flatMap((c) => c.sources))], [bots.commands]);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase().replace(/^!/, "");
    const shown = bots.commands.filter((c) => {
      if (filter === "favorites" ? !favorites.has(c.name) : filter !== "all" && !c.sources.includes(filter)) return false;
      return !q || [c.name, ...c.aliases, describeReply(c.reply)].some((t) => t.toLowerCase().includes(q));
    });
    return filter === "all" ? [...shown.filter((c) => favorites.has(c.name)), ...shown.filter((c) => !favorites.has(c.name))] : shown;
  }, [bots.commands, query, filter, favorites]);

  // A channel with no bot has no button (and a list that stays open while refreshing is not closed under the viewer).
  if (bots.commands.length === 0 && !open) return null;

  const pick = (command: ChannelCommand, send: boolean) => {
    if (send) sendThroughComposer(`!${command.name}`);
    else insertIntoComposer(`!${command.name} `);
    setOpen(false);
  };
  const pills: Array<{ id: Filter; label: string; count: number }> = [
    { id: "all", label: "All", count: bots.commands.length },
    ...(sources.length > 1
      ? sources.map((s) => ({ id: s as Filter, label: SOURCE_NAMES[s], count: bots.commands.filter((c) => c.sources.includes(s)).length }))
      : []),
    { id: "favorites", label: "Starred", count: bots.commands.filter((c) => favorites.has(c.name)).length },
  ];

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(!open)}
        aria-label={t("Bot commands")}
        aria-expanded={open}
        title={t("Bot commands")}
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-sm transition-colors duration-150",
          open ? "bg-signal-soft text-signal" : "text-fog hover:bg-hover hover:text-paper",
        )}
      >
        <Bot animateOnHover animateOnTap className="size-[18px]" />
      </button>
      {open && (
        // Positioned against the composer form, like the emote picker.
        <div
          ref={panelRef}
          className="absolute inset-x-0 bottom-full z-30 mb-2 flex max-h-96 flex-col overflow-hidden rounded-xl border border-seam-strong bg-graphite shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
        >
          <div className="flex items-center gap-2 border-b border-seam px-3">
            <Search animateOnHover animateOnTap className="size-3.5 shrink-0 text-fog" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("Search commands")}
              aria-label={t("Search commands")}
              className="h-10 min-w-0 flex-1 bg-transparent text-xs text-paper outline-none placeholder:text-fog"
            />
            <button
              type="button"
              onClick={bots.refresh}
              aria-label={t("Reload commands")}
              title={t("Reload commands")}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-fog transition-colors hover:bg-hover hover:text-paper"
            >
              <RefreshCw animateOnHover animateOnTap className={cn("size-3.5", bots.loading && "motion-safe:animate-spin")} />
            </button>
          </div>
          {(sources.length > 1 || favorites.size > 0) && (
            <div className="flex flex-wrap gap-1.5 border-b border-seam px-3 py-2" role="group" aria-label={t("Show commands from")}>
              {pills.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={filter === p.id}
                  onClick={() => setFilter(p.id)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-2xs font-medium transition-colors",
                    filter === p.id ? "bg-signal-soft text-signal" : "bg-white/[0.06] text-mist hover:text-paper",
                  )}
                >
                  {t(p.label)} <span className="font-mono text-fog">{p.count}</span>
                </button>
              ))}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-y-auto p-1">
            {bots.loading && bots.commands.length === 0 && <p className="px-2.5 py-2 text-xs text-fog">{t("Loading commands…")}</p>}
            {bots.failed && bots.commands.length === 0 && !bots.loading && (
              <p className="px-2.5 py-2 text-xs text-alert">
                {t("The commands couldn't load.")}{" "}
                <button type="button" onClick={bots.refresh} className="underline underline-offset-2 hover:text-paper">
                  {t("Try again")}
                </button>
              </p>
            )}
            {!bots.loading && !bots.failed && list.length === 0 && (
              <p className="px-2.5 py-2 text-xs text-fog">{t("No commands match.")}</p>
            )}
            {list.map((command) => {
              const { text, full } = replyPreview(command);
              const starredNow = favorites.has(command.name);
              return (
                <div key={command.name} className="group flex items-start gap-0.5 rounded-lg transition-colors hover:bg-hover">
                  <button
                    type="button"
                    aria-pressed={starredNow}
                    aria-label={starredNow ? t("Unstar !{name}", { name: command.name }) : t("Star !{name}", { name: command.name })}
                    onClick={() => toggleFavoriteCommand(slug, command.name)}
                    className={cn(
                      "mt-1.5 ml-1 flex size-6 shrink-0 items-center justify-center rounded-md transition-colors hover:text-paper",
                      starredNow ? "text-amber" : "text-fog/70",
                    )}
                  >
                    <Star animateOnHover animateOnTap className={cn("size-3.5", starredNow && "fill-current")} />
                  </button>
                  <button
                    type="button"
                    title={t("!{name} · Shift+click to send", { name: command.name })}
                    onClick={(e) => pick(command, e.shiftKey)}
                    className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg py-1.5 pr-2.5 pl-1 text-left"
                  >
                    <span className="flex items-center gap-1.5 text-xs">
                      <b className="font-mono text-paper">!{command.name}</b>
                      {command.aliases.length > 0 && (
                        <span className="truncate text-2xs text-fog">{command.aliases.map((a) => `!${a}`).join(" · ")}</span>
                      )}
                      <span className="ml-auto" />
                      <CommandChips command={command} />
                    </span>
                    {text && (
                      <span className="truncate text-2xs leading-snug text-mist" title={full}>
                        {text}
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

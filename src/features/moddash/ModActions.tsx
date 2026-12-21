import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Ban,
  CalendarClock,
  Check,
  Eye,
  Filter,
  Globe,
  Hourglass,
  Languages,
  Pin,
  Smile,
  Tag,
  Trash2,
  Type,
  Users,
  Vote,
  Turtle,
} from "lucide-react";
import { useNow } from "@/components/useNow";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import { getModEvents, type ModEvent } from "@/kick/unofficial/modTools";
import { getChannelUser } from "@/kick/unofficial/channelUser";
import { getChatIdentity } from "@/kick/unofficial/chatIdentity";
import { formatAgo } from "@/lib/format";
import { formatMinutes } from "@/features/chat/useModeration";
import { useWebChannel } from "@/features/channel/useWebChannel";
import { setHiddenEvents, useModDashLayout } from "./modDashLayout";
import { t } from "@/i18n";

const MENU_WIDTH = 224;

/** The kinds of mod action a moderator can filter on, as the dashboard on kick.com groups them. */
export const CATEGORIES = [
  {
    id: "words",
    get label() {
      return t("Banned words");
    },
    types: ["BannedWordAdded", "BannedWordDeleted"],
  },
  {
    id: "bans",
    get label() {
      return t("Bans and unbans");
    },
    types: ["BannedUserAdded", "BannedUserDeleted"],
  },
  {
    id: "category",
    get label() {
      return t("Category change");
    },
    types: ["CategoryChanged"],
  },
  {
    id: "modes",
    get label() {
      return t("Chat mode changes");
    },
    types: [
      "SlowModeActivated",
      "SlowModeDeactivated",
      "EmotesModeActivated",
      "EmotesModeDeactivated",
      "FollowersModeActivated",
      "FollowersModeDeactivated",
      "SubscribersModeActivated",
      "SubscribersModeDeactivated",
      "AccountAgeModeActivated",
      "AccountAgeModeDeactivated",
    ],
  },
  {
    id: "language",
    get label() {
      return t("Language change");
    },
    types: ["LanguageChanged"],
  },
  {
    id: "mature",
    get label() {
      return t("Mature mode change");
    },
    types: ["MatureModeActivated", "MatureModeDeactivated"],
  },
  {
    id: "deleted",
    get label() {
      return t("Deleted messages");
    },
    types: ["MessageDeleted"],
  },
  {
    id: "pins",
    get label() {
      return t("Pin and unpin messages");
    },
    types: ["MessagePinned", "MessageUnpinned"],
  },
  { id: "polls", label: "Polls", types: ["PollCreated", "PollDeleted"] },
  {
    id: "title",
    get label() {
      return t("Title change");
    },
    types: ["TitleChanged"],
  },
  {
    id: "timeouts",
    get label() {
      return t("User timeouts");
    },
    types: ["UserTimeouted", "UserTimeoutLifted"],
  },
  {
    id: "unbans",
    get label() {
      return t("Unban requests");
    },
    types: ["UnbanRequestSubmitted", "UnbanRequestApproved", "UnbanRequestRejected"],
  },
] as const;

export const ICONS: Record<string, ReactNode> = {
  words: <Tag className="size-4" />,
  bans: <Ban className="size-4" />,
  category: <Globe className="size-4" />,
  language: <Languages className="size-4" />,
  mature: <Eye className="size-4" />,
  deleted: <Trash2 className="size-4" />,
  pins: <Pin className="size-4" />,
  polls: <Vote className="size-4" />,
  title: <Type className="size-4" />,
  timeouts: <Hourglass className="size-4" />,
  unbans: <Users className="size-4" />,
};

export function categoryOf(type: string): string | null {
  return CATEGORIES.find((c) => (c.types as readonly string[]).includes(type))?.id ?? null;
}

export function modeIcon(type: string): ReactNode {
  if (type.startsWith("Slow")) return <Turtle className="size-4" />;
  if (type.startsWith("Emotes")) return <Smile className="size-4" />;
  if (type.startsWith("AccountAge")) return <CalendarClock className="size-4" />;
  return <Users className="size-4" />;
}

const MODE_NAMES: Record<string, string> = {
  get SlowMode() {
    return t("Slow mode");
  },
  get EmotesMode() {
    return t("Emotes only");
  },
  get FollowersMode() {
    return t("Followers only");
  },
  get SubscribersMode() {
    return t("Subscribers only");
  },
  get AccountAgeMode() {
    return t("Age of account");
  },
};

/** What a line says: a title, and the sentence under it. */
export function describe(e: Omit<ModEvent, "at">): { title: string; line: string } {
  const by = e.by ?? "a moderator";
  const subject = e.subject ?? "Someone";
  switch (e.type) {
    case "BannedWordAdded":
      return { title: subject, line: t("was added as a blocked term by {by}", { by: by }) };
    case "BannedWordDeleted":
      return { title: subject, line: t("was removed as a blocked term by {by}", { by: by }) };
    case "BannedUserAdded":
      return { title: subject, line: t("was banned by {by}", { by: by }) };
    case "BannedUserDeleted":
      return { title: subject, line: t("was unbanned by {by}", { by: by }) };
    case "UserTimeouted":
      return {
        title: subject,
        line: e.minutes ? t("was timed out for {v1} by {by}", { v1: formatMinutes(e.minutes), by }) : t("was timed out by {by}", { by }),
      };
    case "UnbanRequestSubmitted":
      return { title: subject, line: t("asked to be unbanned") };
    case "UnbanRequestApproved":
      return { title: subject, line: t("was unbanned on request by {by}", { by }) };
    case "UnbanRequestRejected":
      return { title: subject, line: t("had the unban request declined by {by}", { by }) };
    case "UserTimeoutLifted":
      return { title: subject, line: t("had the timeout lifted by {by}", { by }) };
    case "MessageDeleted":
      return { title: subject, line: "had a message deleted" };
    case "MessagePinned":
      return { title: t("Message pinned"), line: t("by {by}", { by }) };
    case "MessageUnpinned":
      return { title: t("Message unpinned"), line: t("by {by}", { by }) };
    case "PollCreated":
      return { title: subject, line: t("poll started by {by}", { by: by }) };
    case "PollDeleted":
      return { title: subject, line: t("poll ended by {by}", { by: by }) };
    case "TitleChanged":
      return { title: t("Title changed"), line: t("{by} changed it to {v2}", { by: by, v2: e.subject ?? "a new title" }) };
    case "LanguageChanged":
      return { title: t("Language changed"), line: t("{by} set it to {v2}", { by: by, v2: e.extra ?? "another language" }) };
    case "CategoryChanged":
      return { title: t("Category changed"), line: `${by} moved the stream${e.extra ? ` to ${e.extra}` : ""}` };
    case "MatureModeActivated":
    case "MatureModeDeactivated":
      return { title: t("Mature mode"), line: t("turned {v1} by {by}", { v1: e.type.endsWith("Activated") ? t("on") : t("off"), by: by }) };
    default: {
      const mode = Object.keys(MODE_NAMES).find((key) => e.type.startsWith(key));
      if (mode)
        return {
          title: MODE_NAMES[mode] as string,
          line: t("turned {v1} by {by}", { v1: e.type.endsWith("Activated") ? t("on") : t("off"), by: by }),
        };
      return { title: e.type.replace(/([a-z])([A-Z])/g, "$1 $2"), line: `by ${by}` };
    }
  }
}

/** A filter button with a checklist of kinds of event; `hidden` holds the ids that are unchecked. */
export function FilterMenu({
  label,
  categories,
  hidden,
  onChange,
}: {
  label: string;
  categories: readonly { id: string; label: string }[];
  hidden: readonly string[];
  onChange(hidden: string[]): void;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!ref.current?.contains(target) && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  const allOn = hidden.length === 0;
  const toggle = (id: string) => onChange(hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={(e) => {
          setAnchor(e.currentTarget.getBoundingClientRect());
          setOpen(!open);
        }}
        aria-label={label}
        aria-expanded={open}
        title={label}
        className={cn("rounded-md p-1.5 transition-colors hover:bg-hover hover:text-paper", open || !allOn ? "text-signal" : "text-fog")}
      >
        <Filter className="size-3.5" />
      </button>
      {open &&
        anchor &&
        // Outside the widget, whose edges would clip it.
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              top: anchor.bottom + 6,
              left: Math.max(8, anchor.right - MENU_WIDTH),
              width: MENU_WIDTH,
              maxHeight: window.innerHeight - anchor.bottom - 14,
            }}
            className="fixed z-50 overflow-y-auto rounded-xl border border-seam-strong bg-graphite p-1.5 shadow-[var(--shadow-pop)]"
          >
            <FilterItem label={t("All")} on={allOn} onClick={() => onChange(allOn ? categories.map((c) => c.id) : [])} />
            <div aria-hidden className="my-1 h-px bg-seam" />
            {categories.map((c) => (
              <FilterItem key={c.id} label={t(c.label)} on={!hidden.includes(c.id)} onClick={() => toggle(c.id)} />
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}

function FilterItem({ label, on, onClick }: { label: string; on: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      role="menuitemcheckbox"
      aria-checked={on}
      onClick={onClick}
      className="flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-xs text-paper transition-colors hover:bg-hover"
    >
      <span className={cn("grid size-4 shrink-0 place-items-center rounded", on ? "bg-signal text-signal-ink" : "ring-1 ring-seam-strong")}>
        {on && <Check className="size-3" strokeWidth={3} />}
      </span>
      {t(label)}
    </button>
  );
}

/** A chatter's colour in this channel, as everyone sees it in chat; cached, the names in mod actions are few. */
export function useChatColor(slug: string, username: string | null): string | null {
  const channelId = useWebChannel(slug).data?.channelId ?? null;
  const user = useQuery({
    queryKey: ["channel-user", slug, username?.toLowerCase()],
    queryFn: () => getChannelUser(slug, username as string),
    enabled: username !== null,
    staleTime: 10 * 60_000,
    retry: false,
  }).data;
  const userId = user?.id ?? null;
  return (
    useQuery({
      queryKey: ["chat-identity", channelId, userId],
      queryFn: () => getChatIdentity(channelId as number, userId as number),
      enabled: channelId !== null && userId !== null,
      staleTime: 10 * 60_000,
      retry: false,
    }).data?.color || null
  );
}

/** A chatter's name in bold and their chat colour; with `onOpen` a button that opens their card. */
export function ChatterName({ name, slug, onOpen }: { name: string; slug: string; onOpen?(name: string, at: Element): void }) {
  const color = useChatColor(slug, name);
  const style = color ? { color } : undefined;
  if (!onOpen) {
    return (
      <span className="font-semibold text-paper" style={style}>
        {name}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => onOpen(name, e.currentTarget)}
      className="cursor-pointer font-semibold text-paper hover:underline"
      style={style}
    >
      {name}
    </button>
  );
}

/** The line with the moderator's name as a `ChatterName`. */
export function LineWithName({
  line,
  name,
  slug,
  onOpen,
}: {
  line: string;
  name: string | null;
  slug: string;
  onOpen?(name: string, at: Element): void;
}) {
  const at = name ? line.lastIndexOf(name) : -1;
  if (!name || at < 0) return <>{line}</>;
  return (
    <>
      {line.slice(0, at)}
      <ChatterName name={name} slug={slug} onOpen={onOpen} />
      {line.slice(at + name.length)}
    </>
  );
}

/** The header control of the Mod actions widget. */
export function ModActionsFilter() {
  const hidden = useModDashLayout((s) => s.hiddenEvents);
  return <FilterMenu label={t("Filter mod actions")} categories={CATEGORIES} hidden={hidden} onChange={setHiddenEvents} />;
}

/** What the moderators did lately in this chat, newest first. It refreshes by itself. */
export function ModActionsBody({ slug }: { slug: string }) {
  const chatroomId = useWebChannel(slug).data?.chatroomId ?? null;
  const hidden = useModDashLayout((s) => s.hiddenEvents);
  const now = useNow();
  const events = useQuery({
    queryKey: ["mod-events", chatroomId],
    queryFn: () => getModEvents(chatroomId as number),
    enabled: chatroomId !== null,
    refetchInterval: 10_000,
    staleTime: 5_000,
  });
  if (events.isPending) return <p className="p-4 text-center text-xs text-fog">{t("Loading…")}</p>;
  if (events.error)
    return (
      <p role="alert" className="p-4 text-xs text-alert">
        {describeError(events.error)}
      </p>
    );
  const shown = (events.data ?? []).filter((e) => {
    const category = categoryOf(e.type);
    return category === null || !hidden.includes(category);
  });
  if (shown.length === 0) return <p className="p-4 text-center text-xs text-fog">{t("No mod actions to show.")}</p>;
  return (
    <ul>
      {shown.map((e, i) => {
        const { title, line } = describe(e);
        const category = categoryOf(e.type);
        return (
          <li key={`${e.at}-${e.type}-${i}`} className="flex gap-3 border-b border-seam px-3.5 py-2.5">
            <span className="mt-0.5 text-mist">
              {category === "modes" ? modeIcon(e.type) : (ICONS[category ?? ""] ?? <Ban className="size-4" />)}
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex items-baseline justify-between gap-2">
                <span className="min-w-0 truncate text-[0.8125rem] font-semibold text-paper">{t(title)}</span>
                <time dateTime={new Date(e.at).toISOString()} className="shrink-0 text-2xs text-fog">
                  {formatAgo(e.at, now)}
                </time>
              </span>
              <span className="text-2xs break-words text-fog">
                <LineWithName line={line} name={e.by} slug={slug} />
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

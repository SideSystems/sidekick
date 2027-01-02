import { useDraggable } from "@dnd-kit/core";
import {
  CalendarDays,
  CircleHelp,
  Clapperboard,
  GalleryThumbnails,
  Gamepad2,
  HeartHandshake,
  History,
  LayoutGrid,
  Link,
  List,
  Plus,
  Share2,
  Smile,
  Target,
  TicketPercent,
  Timer,
  Trophy,
  Type,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import blerpLogo from "@/assets/blerp.png";
import { SocialIcon } from "@/components/SocialIcon";
import { Switch } from "@/components/Switch";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { MAX_BLOCKS } from "../layout/grid";
import { blerpNameOf } from "../layout/links";
import { BLOCKS, type BlockGroup, type BlockType } from "../layout/schema";
import { NO_ROOM, paletteId } from "./BlockDnd";
import { useDraft } from "./draft";
import { Field, Heading, INPUT } from "./fields";
import { say } from "./notice";

const ICONS: Record<Exclude<BlockType, "spotify" | "discord" | "blerp">, LucideIcon> = {
  schedule: CalendarDays,
  countdown: Timer,
  links: Share2,
  list: List,
  link: Link,
  text: Type,
  code: TicketPercent,
  faq: CircleHelp,
  team: UsersRound,
  card: GalleryThumbnails,
  game: Gamepad2,
  goals: Target,
  clip: Clapperboard,
  gallery: LayoutGrid,
  recordings: History,
  supporters: Trophy,
  friends: HeartHandshake,
  emotes: Smile,
};

const GROUPS: [BlockGroup, string][] = [
  ["about", "About you"],
  ["links", "Links"],
  ["stream", "Stream"],
  ["videos", "Videos"],
  ["community", "Community"],
  ["sound", "Music and sounds"],
];

export function TypeIcon({ type, className }: { type: BlockType; className?: string }) {
  const size = cn("size-4 shrink-0", className);
  if (type === "spotify" || type === "discord") return <SocialIcon platform={type} className={size} />;
  // Only the mark: the word after it is the name beside the icon.
  if (type === "blerp")
    return (
      <span aria-hidden className={cn(size, "overflow-hidden")}>
        <img src={blerpLogo} alt="" draggable={false} className="h-full max-w-none" />
      </span>
    );
  const Icon = ICONS[type];
  return <Icon aria-hidden className={size} />;
}

function PaletteItem({ type, used, full, still }: { type: BlockType; used: boolean; full: boolean; still: boolean }) {
  const disabled = used || full;
  const { setNodeRef, listeners } = useDraggable({ id: paletteId(type), disabled: disabled || still });
  return (
    <button
      ref={setNodeRef}
      type="button"
      data-drag
      disabled={disabled}
      {...listeners}
      onClick={() => useDraft.getState().add(type) || say(t(NO_ROOM))}
      className="group/item flex h-9 w-full touch-none items-center gap-2.5 rounded-xl px-2.5 text-left text-[0.8125rem] text-mist transition-colors duration-150 enabled:hover:bg-hover enabled:hover:text-paper disabled:opacity-40"
    >
      <TypeIcon type={type} />
      <span className="min-w-0 flex-1 truncate">{t(BLOCKS[type].label)}</span>
      {used ? (
        <span className="text-2xs text-fog">{t("added")}</span>
      ) : (
        <Plus aria-hidden className="size-3.5 text-fog opacity-0 transition-opacity group-hover/item:opacity-100" />
      )}
    </button>
  );
}

export function BlockPalette({ still }: { still: boolean }) {
  const { layout, spotifyHidden, blerpHidden, blerpName } = useDraft((s) => s.content);
  const set = useDraft((s) => s.set);
  const count = layout.blocks.length;
  return (
    <aside
      aria-label={t("Add a block")}
      className="flex w-56 shrink-0 flex-col gap-6 overflow-y-auto rounded-2xl bg-graphite p-3 [scrollbar-width:none] @max-[960px]/dash:w-72 @max-[960px]/dash:group-data-selected/dash:hidden"
    >
      <section>
        <Heading aside={`${count} / ${MAX_BLOCKS}`}>{t("Add a block")}</Heading>
        {GROUPS.map(([group, name]) => (
          <div key={group} role="group" aria-label={t(name)} className="mt-3 flex flex-col">
            <h3 className="px-2.5 pb-1 text-xs text-fog">{t(name)}</h3>
            {(Object.keys(BLOCKS) as BlockType[])
              .filter((type) => BLOCKS[type].group === group)
              .map((type) => (
                <PaletteItem
                  key={type}
                  type={type}
                  used={!BLOCKS[type].repeat && layout.blocks.some((b) => b.type === type)}
                  full={count >= MAX_BLOCKS}
                  still={still}
                />
              ))}
          </div>
        ))}
      </section>
      <section className="flex flex-col gap-3 px-2.5">
        <Heading className="-mx-2.5">{t("Outside the grid")}</Heading>
        <label className="flex items-center justify-between gap-3 text-[0.8125rem] text-mist">
          {t("Spotify in the header")}
          <Switch checked={!spotifyHidden} onChange={(on) => set({ spotifyHidden: !on })} />
        </label>
        <label className="flex items-center justify-between gap-3 text-[0.8125rem] text-mist">
          {t("Blerp under the chat")}
          <Switch checked={!blerpHidden} onChange={(on) => set({ blerpHidden: !on })} />
        </label>
        <Field
          label={t("Your Blerp page")}
          hint={t("For the block and the button. Empty: found by the channel's name.")}
          error={blerpNameOf(blerpName) === undefined ? t("This is not a Blerp page") : undefined}
        >
          <input
            value={blerpName}
            maxLength={100}
            placeholder="blerp.com/x/name"
            onChange={(e) => set({ blerpName: e.target.value })}
            className={INPUT}
          />
        </Field>
      </section>
    </aside>
  );
}

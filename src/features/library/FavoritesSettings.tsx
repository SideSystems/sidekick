import type { CSSProperties } from "react";
import { keyOf } from "@/lib/channelKey";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { Star } from "@/components/animate-ui/icons/star";
import { X } from "@/components/animate-ui/icons/x";
import { Avatar } from "@/components/Avatar";
import { Select } from "@/components/Select";
import { cn } from "@/lib/cn";
import { Section } from "@/features/settings/controls";
import { setFavoriteOrder, toggleFavorite, useFavorites } from "./favorites";
import { useAllFollows } from "./library";
import { t } from "@/i18n";

const keepToColumn: Modifier = ({ transform }) => ({ ...transform, x: 0 });
const ADD = "";

/**
 * Every favorite channel, live or not, in the order the sidebar uses. Drag the grip (or focus it and use Space and the
 * arrow keys) to rearrange; the live ones show in that order above the other live channels.
 */
export function FavoritesSettings() {
  const slugs = useFavorites((s) => s.slugs);
  const follows = useAllFollows();
  const known = new Map(follows.map((f) => [keyOf(f), f]));
  // A favorite whose channel isn't followed any more has nothing to show, so it isn't listed.
  const shown = slugs.filter((slug) => known.has(slug));
  const candidates = follows.filter((f) => !slugs.includes(keyOf(f))).sort((a, b) => a.name.localeCompare(b.name));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const next = arrayMove([...shown], shown.indexOf(String(active.id)), shown.indexOf(String(over.id)));
    // Favorites that are not followed any more keep their place at the end.
    setFavoriteOrder([...next, ...slugs.filter((s) => !known.has(s))]);
  };

  return (
    <Section title={t("Favorite channels")}>
      <p className="text-xs text-fog">
        {t(
          "Favorites that are live show in their own FAVORITES section above LIVE in the sidebar, in this order. Star a channel in the sidebar or add it here.",
        )}
      </p>
      {shown.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} modifiers={[keepToColumn]} onDragEnd={onDragEnd}>
          <SortableContext items={shown} strategy={verticalListSortingStrategy}>
            <ul className="flex flex-col gap-1.5">
              {shown.map((slug) => {
                const follow = known.get(slug);
                return follow ? <FavoriteRow key={slug} slug={slug} name={follow.name} avatarUrl={follow.avatarUrl} /> : null;
              })}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      {candidates.length > 0 && (
        <Select
          label={t("Add a favorite channel")}
          value={ADD}
          options={[
            { value: ADD, label: "Add a channel…", text: "" },
            ...candidates.map((f) => ({ value: keyOf(f), label: f.platform === "twitch" ? `${f.name} (Twitch)` : f.name, text: f.name })),
          ]}
          onChange={(slug) => slug !== ADD && toggleFavorite(slug)}
          className="w-full"
        />
      )}
      {shown.length === 0 && candidates.length === 0 && (
        <p className="text-xs text-fog">{t("Follow a channel first, then it can be a favorite.")}</p>
      )}
    </Section>
  );
}

function FavoriteRow({ slug, name, avatarUrl }: { slug: string; name: string; avatarUrl: string | null }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: slug });
  const style: CSSProperties = { transform: CSS.Translate.toString(transform), transition };
  return (
    <li
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-2.5 rounded-lg bg-ink/60 px-2 py-1.5 text-xs text-paper",
        isDragging && "relative z-10 bg-raised shadow-[var(--shadow-pop)] ring-1 ring-signal-line",
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={t("Move {name}", { name: name })}
        title={t("Drag to reorder")}
        className="-ml-0.5 cursor-grab touch-none rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper active:cursor-grabbing"
      >
        <GripVertical className="size-4" />
      </button>
      <Avatar src={avatarUrl} name={name} size={24} />
      <span className="min-w-0 flex-1 truncate font-semibold">{name}</span>
      <Star animateOnHover animateOnTap className="size-3.5 shrink-0 fill-[#f5c518] text-[#f5c518]" />
      <button
        type="button"
        onClick={() => toggleFavorite(slug)}
        aria-label={t("Remove {name} from favorites", { name: name })}
        title={t("Remove from favorites")}
        className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-alert"
      >
        <X animateOnHover animateOnTap className="size-3.5" />
      </button>
    </li>
  );
}

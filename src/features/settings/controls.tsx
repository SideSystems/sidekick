import { useRef, useState, type ReactNode } from "react";
import { closestCenter, DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Download, GripVertical, Minus, Pencil, Smile, Upload } from "lucide-react";
import { Pin } from "@/components/animate-ui/icons/pin";
import { Play } from "@/components/animate-ui/icons/play";
import { Plus } from "@/components/animate-ui/icons/plus";
import { Trash2 } from "@/components/animate-ui/icons/trash-2";
import { X } from "@/components/animate-ui/icons/x";
import type { Emote, EmoteCatalog } from "@/kick/emotes";
import { EmotePicker } from "@/features/emotes/EmotePicker";
import { EmoteText } from "@/features/emotes/EmoteText";
import { EmoteCatalogContext } from "@/features/emotes/useEmoteCatalog";
import { useLiveChat } from "@/features/chat/liveChat";
import { playSound, SOUNDS } from "@/features/chat/chatSounds";
import { playKeystroke, TYPING_SOUNDS, type TypingSoundId } from "@/features/chat/typingSounds";
import { Button } from "@/components/Button";
import { Select } from "@/components/Select";
import { cn } from "@/lib/cn";
import {
  deleteCopypasta,
  exportCopypastas,
  importCopypastas,
  reorderCopypastas,
  saveCopypasta,
  useChatPrefs,
  type Copypasta,
} from "@/features/chat/chatPrefs";
import { updateSettings, useSettings, type Settings } from "./settings";
import { t } from "@/i18n";

/** A card of settings; without a title when the page's own heading already names it. */
export function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3.5 rounded-xl bg-raised/50 p-5 @max-2xl:p-3.5 ring-1 ring-white/[0.04]">
      {title && <h2 className="text-sm font-semibold tracking-[-0.01em] text-paper">{t(title)}</h2>}
      {children}
    </section>
  );
}

export type BooleanSetting = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

/** A setting's name, with an optional line of explanation under it. */
function Label({ label, hint }: { label: string; hint?: string }) {
  if (!hint) return <>{t(label)}</>;
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      {t(label)}
      <span className="text-2xs leading-snug text-fog">{t(hint)}</span>
    </span>
  );
}

export function Toggle({ setting, label, hint }: { setting: BooleanSetting; label: string; hint?: string }) {
  const value = useSettings((s) => s[setting]);
  return <SwitchRow label={label} hint={hint} checked={value} onChange={(on) => updateSettings({ [setting]: on })} />;
}

/** A switch with its name, for a value kept anywhere. */
export function SwitchRow(props: { label: string; hint?: string; checked: boolean; onChange(checked: boolean): void }) {
  const { label, hint, checked, onChange } = props;
  return (
    <label className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
      <Label label={label} hint={hint} />
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={cn("relative h-5 w-9 shrink-0 rounded-full transition-colors duration-150", checked ? "bg-signal" : "bg-seam-strong")}
      >
        <span
          className={cn(
            "absolute top-[3px] left-[3px] size-3.5 rounded-full shadow-sm transition-transform duration-150 ease-out-quick",
            checked ? "translate-x-4 bg-signal-ink" : "bg-mist",
          )}
        />
      </button>
    </label>
  );
}

export const FONT_SIZES: Array<{ value: Settings["chatFontSize"]; label: string }> = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
];

export function FontSizeSetting() {
  const current = useSettings((s) => s.chatFontSize);
  return (
    <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
      {t("Chat text size")}
      <div className="flex rounded-lg border border-seam bg-ink p-0.5" role="radiogroup" aria-label={t("Chat text size")}>
        {FONT_SIZES.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={current === value}
            onClick={() => updateSettings({ chatFontSize: value })}
            className={cn(
              "rounded-md px-3 py-1 text-xs font-medium transition-colors",
              current === value ? "bg-signal text-signal-ink" : "text-fog hover:text-paper",
            )}
          >
            {t(label)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Words that highlight a message, as chips: Enter or comma adds, × or Backspace removes. */
export function HighlightWordsSetting() {
  const words = useSettings((s) => s.highlightWords);
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const fresh = raw
      .split(",")
      .map((w) => w.trim())
      .filter((w) => w.length > 0 && w.length <= 40);
    if (fresh.length) updateSettings({ highlightWords: [...new Set([...words, ...fresh])].slice(0, 50) });
    setDraft("");
  };
  const remove = (word: string) => updateSettings({ highlightWords: words.filter((w) => w !== word) });
  return (
    <div className="flex flex-col gap-1.5 text-[0.8125rem] text-mist">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-seam bg-ink px-2 py-1.5 focus-within:border-signal-line">
        {words.map((word) => (
          <span key={word} className="flex items-center gap-0.5 rounded-md bg-amber/15 py-0.5 pr-0.5 pl-2 text-xs text-amber">
            {word}
            <button
              type="button"
              onClick={() => remove(word)}
              aria-label={t("Remove {word}", { word: word })}
              className="rounded p-0.5 transition-colors hover:bg-amber/20"
            >
              <X animateOnHover animateOnTap className="size-3" />
            </button>
          </span>
        ))}
        <input
          value={draft}
          onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && words.length) {
              remove(words[words.length - 1] as string);
            }
          }}
          onBlur={() => draft && add(draft)}
          placeholder={words.length ? t("Add a word") : t("Add a word and press Enter")}
          aria-label={t("Add a highlight word")}
          className="h-6 min-w-24 flex-1 bg-transparent px-1 text-xs text-paper outline-none placeholder:text-fog"
        />
      </div>
      <span className="text-2xs text-fog">
        {t("Messages with any of these whole words get an amber mark. Your own messages never do.")}
      </span>
    </div>
  );
}

export type PercentKey =
  "mentionVolume" | "highlightVolume" | "fullscreenChatOpacity" | "typingVolume" | "bigPicturePreviewVolume" | "caseVolume";

/** A 0–1 setting as a slider in percent. */
export function PercentSetting({ setting, label, onRelease }: { setting: PercentKey; label: string; onRelease?(): void }) {
  const value = useSettings((s) => s[setting]);
  return (
    <label className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
      {t(label)}
      <span className="flex items-center gap-2.5">
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={value}
          onChange={(e) => updateSettings({ [setting]: Number(e.target.value) })}
          onPointerUp={onRelease}
          className="w-32 accent-signal"
          aria-label={label}
        />
        <span className="w-9 text-right font-mono text-xs text-fog tabular">{Math.round(value * 100)}%</span>
      </span>
    </label>
  );
}

/**
 * Saved messages; pinned ones show as chips above the message box. Messages
 * show with their emotes, and the editor has an emote picker and a preview
 * of how chat will show the message (using the open channel's emotes).
 */
export function CopypastaSection() {
  const pastas = useChatPrefs((s) => s.copypastas);
  const catalog = useLiveChat((s) => s.catalog);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editing, setEditing] = useState<Copypasta | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const reset = () => {
    setEditing(null);
    setTitle("");
    setText("");
  };
  const add = () => {
    if (!text.trim()) return;
    saveCopypasta({ id: editing?.id, title, text, pinned: editing?.pinned ?? true });
    reset();
  };
  const remove = (pasta: Copypasta) => {
    if (editing?.id === pasta.id) reset();
    deleteCopypasta(pasta.id);
  };
  // A few pixels first, so the pin, edit and delete buttons still click.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const ids = pastas.map((p) => p.id);
    reorderCopypastas(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };
  const [transfer, setTransfer] = useState<string | null>(null);
  const exportAll = async () => {
    try {
      await navigator.clipboard.writeText(exportCopypastas());
      setTransfer(t("{length} copied to the clipboard", { length: pastas.length }));
    } catch {
      setTransfer(t("The clipboard is not available"));
    }
  };
  const importFromClipboard = async () => {
    try {
      const added = importCopypastas(await navigator.clipboard.readText());
      setTransfer(added === null ? t("The clipboard does not hold exported copypastas") : t("{added} added", { added: added }));
    } catch {
      setTransfer(t("The clipboard is not available"));
    }
  };
  const edit = (pasta: Copypasta) => {
    setEditing(pasta);
    setTitle(pasta.title);
    setText(pasta.text);
    // The form is below the list: bring it into view.
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      textRef.current?.focus();
    });
  };
  // At the caret, with spaces around it so it stays a separate word.
  const insertEmote = (emote: Emote) => {
    const el = textRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const piece = `${before && !before.endsWith(" ") ? " " : ""}${emote.name}${after.startsWith(" ") ? "" : " "}`;
    const next = (before + piece + after).slice(0, 500);
    setText(next);
    requestAnimationFrame(() => {
      el?.focus();
      const caret = Math.min(next.length, before.length + piece.length);
      el?.setSelectionRange(caret, caret);
    });
  };
  return (
    <Section title={t("Copypastas")}>
      <p className="-mt-1.5 text-xs text-fog">
        {t("Pinned copypastas appear above the message box: click to send, Shift+click to edit before sending. Drag to reorder. Write")}{" "}
        {t("{channel}")} {t("or")} {t("{user}")} {t("to put in the channel's or your own name.")}
      </p>
      <div className="-mt-1 flex items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => void exportAll()} disabled={pastas.length === 0}>
          <Download className="size-3.5" /> {t("Copy all")}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void importFromClipboard()}>
          <Upload className="size-3.5" /> {t("Paste from clipboard")}
        </Button>
        {transfer && <span className="text-2xs text-fog">{transfer}</span>}
      </div>
      {pastas.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={pastas.map((p) => p.id)} strategy={verticalListSortingStrategy}>
            <ul className="flex flex-col gap-1.5">
              {pastas.map((pasta) => (
                <PastaRow
                  key={pasta.id}
                  pasta={pasta}
                  catalog={catalog}
                  editing={editing?.id === pasta.id}
                  onEdit={edit}
                  onDelete={remove}
                />
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
      <div ref={formRef} className="flex flex-col gap-2">
        {editing && <p className="text-xs font-semibold text-paper">{t("Edit copypasta")}</p>}
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={60}
          placeholder={t("Name (optional, shown on the chip)")}
          className="h-9 rounded-lg border border-seam bg-ink px-3 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
        />
        <div className="relative">
          <textarea
            ref={textRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder={t("Message")}
            className="block w-full resize-none rounded-lg border border-seam bg-ink py-2 pr-10 pl-3 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
          />
          <button
            type="button"
            data-emote-picker-toggle
            onClick={() => setPickerOpen(!pickerOpen)}
            disabled={!catalog}
            aria-label={t("Emotes")}
            aria-expanded={pickerOpen}
            title={catalog ? t("Emotes") : t("Open a channel to use its emotes")}
            className={cn(
              "absolute top-1.5 right-1.5 flex size-7 items-center justify-center rounded-md transition-colors disabled:cursor-not-allowed disabled:opacity-40",
              pickerOpen ? "bg-hover text-signal" : "text-fog hover:bg-hover hover:text-paper",
            )}
          >
            <Smile className="size-4" />
          </button>
          {pickerOpen && catalog && (
            <EmoteCatalogContext.Provider value={catalog}>
              <EmotePicker onPick={insertEmote} onClose={() => setPickerOpen(false)} />
            </EmoteCatalogContext.Provider>
          )}
        </div>
        {text.trim() && (
          <div className="rounded-lg bg-ink/60 px-3 py-2 motion-safe:animate-[fade-in_150ms_ease-out]">
            <p className="mb-0.5 text-[0.625rem] font-semibold tracking-wide text-fog uppercase">{t("Preview")}</p>
            <p className="text-xs leading-7 break-words text-paper">{catalog ? <EmoteText text={text} catalog={catalog} /> : text}</p>
          </div>
        )}
        <div className="flex justify-end gap-2">
          {editing && (
            <Button size="sm" variant="ghost" onClick={reset}>
              {t("Cancel")}
            </Button>
          )}
          <Button size="sm" onClick={add} disabled={!text.trim()}>
            {editing ? t("Save changes") : t("Save copypasta")}
          </Button>
        </div>
      </div>
    </Section>
  );
}

function PastaRow({
  pasta,
  catalog,
  editing,
  onEdit,
  onDelete,
}: {
  pasta: Copypasta;
  catalog: EmoteCatalog | null;
  editing: boolean;
  onEdit(pasta: Copypasta): void;
  onDelete(pasta: Copypasta): void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: pasta.id });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        "flex items-start gap-2 rounded-lg bg-ink/60 py-2 pr-3 pl-1.5",
        editing && "ring-1 ring-signal-line",
        isDragging && "relative z-10 shadow-[var(--shadow-pop)]",
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t("Drag to reorder")}
        title={t("Drag to reorder")}
        className="mt-1 cursor-grab touch-none rounded-md p-1 text-fog/60 transition-colors hover:text-paper active:cursor-grabbing"
      >
        <GripVertical className="size-3.5" />
      </button>
      <div className="min-w-0 flex-1">
        {pasta.title && <p className="truncate text-xs font-semibold text-paper">{pasta.title}</p>}
        <p className="line-clamp-2 text-xs leading-7 break-words text-mist">
          {catalog ? <EmoteText text={pasta.text} catalog={catalog} /> : pasta.text}
        </p>
      </div>
      <button
        type="button"
        onClick={() => saveCopypasta({ ...pasta, pinned: !pasta.pinned })}
        aria-pressed={pasta.pinned}
        title={pasta.pinned ? t("Unpin") : t("Pin above the message box")}
        className={cn("rounded-md p-1.5 transition-colors hover:bg-hover", pasta.pinned ? "text-signal" : "text-fog hover:text-paper")}
      >
        <Pin animateOnHover animateOnTap className={cn("size-3.5", pasta.pinned && "fill-current")} />
      </button>
      <button
        type="button"
        onClick={() => onEdit(pasta)}
        aria-label={t("Edit copypasta")}
        title={t("Edit")}
        className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-paper"
      >
        <Pencil className="size-3.5" />
      </button>
      <button
        type="button"
        onClick={() => onDelete(pasta)}
        aria-label={t("Delete copypasta")}
        title={t("Delete")}
        className="rounded-md p-1.5 text-fog transition-colors hover:bg-hover hover:text-alert"
      >
        <Trash2 animateOnHover animateOnTap className="size-3.5" />
      </button>
    </li>
  );
}

/** Settings whose value is one of a few fixed strings or numbers. */
type ChoiceKey = {
  [K in keyof Settings]: Settings[K] extends string | number
    ? string extends Settings[K]
      ? never
      : number extends Settings[K]
        ? never
        : K
    : never;
}[keyof Settings];

/** One of a few options, as a segmented control. */
export function ChoiceSetting<K extends ChoiceKey>({
  setting,
  label,
  hint,
  options,
}: {
  setting: K;
  label: string;
  hint?: string;
  options: Array<{ value: Settings[K]; label: string }>;
}) {
  const current = useSettings((s) => s[setting]);
  return (
    <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
      <Label label={label} hint={hint} />
      <div className="flex shrink-0 rounded-lg border border-seam bg-ink p-0.5" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={String(option.value)}
            type="button"
            role="radio"
            aria-checked={current === option.value}
            onClick={() => updateSettings({ [setting]: option.value })}
            className={cn(
              "rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors",
              current === option.value ? "bg-signal text-signal-ink" : "text-fog hover:text-paper",
            )}
          >
            {t(option.label)}
          </button>
        ))}
      </div>
    </div>
  );
}

type StepperKey = "quickEmoteCount" | "quickBarRows" | "ctrlClickRepeat" | "flyingEmotesThreshold" | "chatWidth" | "quickTimeoutMinutes";

/** A whole number with − and + buttons. */
export function StepperSetting({
  setting,
  label,
  hint,
  min,
  max,
  step = 1,
  unit = "",
}: {
  setting: StepperKey;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step?: number;
  unit?: string;
}) {
  const value = useSettings((s) => s[setting]);
  const set = (next: number) => updateSettings({ [setting]: Math.min(max, Math.max(min, next)) });
  const button =
    "flex size-7 items-center justify-center rounded-md text-fog transition-colors hover:bg-hover hover:text-paper disabled:pointer-events-none disabled:opacity-40";
  return (
    <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
      <Label label={label} hint={hint} />
      <div className="flex shrink-0 items-center rounded-lg border border-seam bg-ink p-0.5">
        <button type="button" className={button} onClick={() => set(value - step)} disabled={value <= min} aria-label={`Fewer: ${label}`}>
          <Minus className="size-3.5" />
        </button>
        <span className="min-w-7 px-1 text-center font-mono text-xs text-paper tabular">
          {value}
          {unit}
        </span>
        <button type="button" className={button} onClick={() => set(value + step)} disabled={value >= max} aria-label={`More: ${label}`}>
          <Plus animateOnHover animateOnTap className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Which keystroke sound the message box makes, with a preview and its volume. */
export function TypingSoundSetting() {
  const id = useSettings((s) => s.typingSoundId);
  const enabled = useSettings((s) => s.typingSound);
  const preview = () => {
    const s = useSettings.getState();
    playKeystroke(s.typingSoundId, s.typingVolume, "letter", true);
  };
  return (
    <div
      className={cn("flex flex-col gap-2.5 transition-opacity duration-150", !enabled && "pointer-events-none opacity-50")}
      aria-disabled={!enabled}
    >
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        {t("Sound")}
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={preview}
            aria-label={t("Play the typing sound")}
            title={t("Play")}
            className="flex size-8 items-center justify-center rounded-lg text-fog transition-colors hover:bg-hover hover:text-paper"
          >
            <Play animateOnHover animateOnTap className="size-3.5 fill-current" />
          </button>
          <Select
            value={id}
            options={TYPING_SOUNDS.map((sound) => ({ value: sound.id, label: sound.label }))}
            onChange={(next) => {
              updateSettings({ typingSoundId: next as TypingSoundId });
              preview();
            }}
            label={t("Typing sound")}
            className="w-36"
          />
        </span>
      </div>
      <PercentSetting setting="typingVolume" label={t("Volume")} onRelease={preview} />
    </div>
  );
}

/** Which sound plays for mentions or highlight words, with a preview and its own volume. */
export function SoundSetting({ kind, label }: { kind: "mention" | "highlight"; label: string }) {
  const idKey = kind === "mention" ? "mentionSoundId" : "highlightSoundId";
  const volumeKey = kind === "mention" ? "mentionVolume" : "highlightVolume";
  const id = useSettings((s) => s[idKey]);
  const preview = () => {
    const s = useSettings.getState();
    playSound(s[idKey], s[volumeKey], true);
  };
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center @max-2xl:flex-wrap justify-between gap-x-4 gap-y-2 text-[0.8125rem] text-mist">
        {t(label)}
        <span className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={preview}
            aria-label={t("Play {v1}", { v1: label.toLowerCase() })}
            title={t("Play")}
            className="flex size-8 items-center justify-center rounded-lg text-fog transition-colors hover:bg-hover hover:text-paper"
          >
            <Play animateOnHover animateOnTap className="size-3.5 fill-current" />
          </button>
          <Select
            value={id}
            options={SOUNDS.map((sound) => ({ value: sound.id, label: sound.label }))}
            onChange={(next) => {
              updateSettings({ [idKey]: next as Settings[typeof idKey] });
              preview();
            }}
            label={label}
            className="w-28"
          />
        </span>
      </div>
      <PercentSetting setting={volumeKey} label={t("Volume")} onRelease={preview} />
    </div>
  );
}

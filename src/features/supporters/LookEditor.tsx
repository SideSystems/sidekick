import { useDeferredValue, useId, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Folder, Lock } from "lucide-react";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { Button } from "@/components/Button";
import { SwitchRow } from "@/features/settings/controls";
import { getLanguage, t } from "@/i18n";
import { cn } from "@/lib/cn";
import { ART, FLAGS, LOOPS } from "./art";
import { BackgroundCrop } from "./BackgroundCrop";
import { CardPreview } from "./CardPreview";
import {
  cropOf,
  DEFAULT_LOOK,
  lookNameCss,
  LOOKS,
  PALETTES,
  type Look,
  type LookPiece,
  type LookSlot,
  type PaletteId,
  type Rarity,
} from "./looks";
import { chooseStart, keepSaved, SAVING, saveSupport, supportError, type MySupport } from "./mySupport";
import { backgroundError, removeBackground, uploadBackground } from "./ownBackground";
import { SimpleBackground, SimpleOrnament } from "./simpleArt";
import { OwnBackground } from "./SupporterCard";
import { SupporterHeart } from "./SupporterHeart";
import type { Supporter } from "./supporters";

const TABS: readonly { id: LookSlot | "card"; label: string }[] = [
  { id: "palette", label: "Colours" },
  { id: "name", label: "Name" },
  { id: "ornament", label: "Picture" },
  { id: "frame", label: "Frame" },
  { id: "background", label: "Background" },
  { id: "card", label: "Extras" },
];
export const SLOT_LABEL = Object.fromEntries(TABS.map(({ id, label }) => [id, label])) as Record<LookSlot, string>;
const SLOTS: readonly LookSlot[] = ["palette", "name", "ornament", "frame", "background"];

export const RARITY: Record<Rarity, { label: string; color: string }> = {
  common: { label: "Common", color: "var(--color-mist)" },
  rare: { label: "Rare", color: "#6aa8ff" },
  epic: { label: "Epic", color: "#c08bff" },
  legendary: { label: "Legendary", color: "#ffc83d" },
};
const ORDER: (Rarity | null)[] = [null, "common", "rare", "epic", "legendary"];

const pieceOf = (look: Look, slot: LookSlot) => LOOKS.find((piece) => piece.id === `${slot}:${look[slot]}`);

/** The pieces of a look somebody does not have, in the order of the tabs. */
export function missingPieces(look: Look, owned: readonly string[]): LookPiece[] {
  return SLOTS.flatMap((slot) => pieceOf(look, slot) ?? []).filter((piece) => piece.gain !== "basic" && !owned.includes(piece.id));
}

/** The saved look. Their own background that is gone gives way to the basic one: it could not be saved again. */
export function startLook({ look, background }: Pick<MySupport, "look" | "background">): Look {
  if (!look) return DEFAULT_LOOK;
  return look.background === "own" && !background?.id ? { ...look, background: "gradient" } : look;
}

/** Tries every piece on a live card. Only pieces the person has can be saved. */
export function LookEditor(props: {
  me: MySupport;
  preview: Supporter;
  name: string;
  avatarUrl: string | null;
  onBack(): void;
}): ReactElement {
  const { me, name, avatarUrl, onBack } = props;
  const client = useQueryClient();
  const saved = startLook(me);
  const [look, setLook] = useState(saved);
  const [tab, setTab] = useState<LookSlot | "card">("palette");
  const [flags, setFlags] = useState(false);
  const active = me.activeUntil !== null;
  const missing = missingPieces(look, me.owned);
  const dirty = JSON.stringify(look) !== JSON.stringify(saved);
  const refresh = () => client.invalidateQueries({ queryKey: ["my-support"] });
  const save = useMutation({
    mutationKey: SAVING,
    mutationFn: (look: Look) => saveSupport({ look }, me),
    onSuccess: (_, look) => void keepSaved(client, { look }),
    onSettled: refresh,
  });
  const change = (changes: Partial<Look>) => {
    save.reset();
    setLook((now) => ({ ...now, ...changes }));
  };
  const supporter: Supporter = {
    ...props.preview,
    look,
    number: look.showNumber ? (me.number ?? 42) : null,
    days: look.showDays ? props.preview.days : null,
  };
  const nameCss = lookNameCss(look);

  return (
    // The widest frames reach past the preview: they may be cut off, but must not make the page scroll sideways.
    <div className="-mx-6 flex flex-col gap-4 overflow-x-clip px-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 self-start rounded-md text-[0.8125rem] text-mist transition-colors hover:text-paper"
      >
        <ArrowLeft animateOnHover className="size-4" />
        {t("Back to support")}
      </button>
      <div className="flex gap-6 @max-2xl:flex-col-reverse">
        <div className="min-w-0 flex-1">
          <div role="tablist" aria-label={t("My look")} className="mb-3 -ml-2 flex flex-wrap gap-0.5">
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setFlags(false);
                }}
                className={cn(
                  "rounded-lg px-2 py-1 text-xs font-medium transition-colors",
                  tab === id ? "bg-hover text-paper" : "text-fog hover:text-paper",
                )}
              >
                {t(label)}
              </button>
            ))}
          </div>
          {tab === "card" ? (
            <Extras look={look} onChange={change} />
          ) : (
            <>
              {tab === "background" && (active || me.background) && (
                <OwnUpload me={me} active={active} onWear={(background) => change({ background })} onRefresh={refresh}>
                  {active && look.background === "own" && me.background?.id && (
                    <BackgroundCrop crop={cropOf(look, me.background.id)} onChange={(crop) => change({ crop })} />
                  )}
                </OwnUpload>
              )}
              {tab === "name" && flags ? (
                <Flags
                  value={look.nameColor ? look.flag : null}
                  name={name}
                  look={look}
                  onPick={(flag) => change({ flag, nameColor: true })}
                  onBack={() => setFlags(false)}
                />
              ) : (
                <Pieces
                  slot={tab}
                  look={look}
                  name={name}
                  owned={me.owned}
                  own={me.background?.id ?? null}
                  onPick={(piece) => change({ [tab]: piece, ...(tab === "name" && { flag: null, nameColor: true }) })}
                  onFlags={() => setFlags(true)}
                />
              )}
            </>
          )}
        </div>

        {/* Room above and beside the card for frames that reach over its edges. */}
        <div className="sticky top-0 flex w-[248px] shrink-0 flex-col gap-3 self-start pt-14 @max-2xl:static @max-2xl:self-center">
          <div className="self-center">
            <CardPreview supporter={supporter} name={name} avatarUrl={avatarUrl} scale={0.6} />
          </div>
          <div className="relative z-20 mt-8 rounded-lg bg-ink px-3 py-2 text-[0.8125rem]">
            {look.heart && (
              <SupporterHeart tier={supporter.tier} palette={look.palette} className="mr-1 inline-block size-4 align-[-3px]" />
            )}
            <span className="font-semibold" style={nameCss ?? undefined}>
              {name}
            </span>
            <span className="text-paper">: {t("this is how you look in chat")}</span>
          </div>
          <Finish
            me={me}
            missing={missing}
            slot={tab}
            canSave={active && dirty && missing.length === 0 && !save.isPending}
            onSave={() => save.mutate(look)}
            onReset={dirty ? () => change(saved) : undefined}
            onChosen={refresh}
          />
          {save.error && (
            <p role="alert" className="text-xs text-live">
              {supportError(save.error)}
            </p>
          )}
          {save.isSuccess && !dirty && (
            <p role="status" className="text-xs text-mist">
              {t("Saved. Others see it within a few minutes.")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** "Dragon (frame)": pieces of one set share a name. */
const named = (piece: LookPiece) => `${t(piece.label)} (${t(SLOT_LABEL[piece.slot]).toLowerCase()})`;

/** What stands between the look and saving it, and the buttons. */
function Finish(props: {
  me: MySupport;
  missing: LookPiece[];
  slot: string;
  canSave: boolean;
  onSave(): void;
  onReset?(): void;
  onChosen(): void;
}) {
  const { me, missing, slot, canSave, onSave, onReset, onChosen } = props;
  const [asked, setAsked] = useState<string | null>(null);
  const choose = useMutation({ mutationFn: chooseStart, onSettled: onChosen });
  // The one on the open tab first: that is what the person is looking at.
  const choices = me.canChoose ? missing.filter((piece) => piece.rarity === "common" || piece.rarity === "rare") : [];
  const free = choices.find((piece) => piece.slot === slot) ?? choices[0];
  return (
    <div className="flex flex-col gap-2 text-xs text-mist">
      {me.activeUntil === null ? (
        <p>{t("Try anything you like. Saving a look is for people who support SideKick.")}</p>
      ) : (
        missing.length > 0 && (
          <p>
            {t("You don't have yet: {pieces}.", {
              pieces: missing.map(named).join(", "),
            })}
          </p>
        )
      )}
      {me.canChoose && !free && <p>{t("You may pick one common or rare look for free. Try one on and take it.")}</p>}
      {free &&
        (asked === free.id ? (
          <div className="flex flex-col gap-2 rounded-lg bg-hover p-3">
            <p className="text-paper">{t("You choose only once. Take {piece}?", { piece: named(free) })}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="primary" disabled={choose.isPending} onClick={() => choose.mutate(free.id)}>
                {t("Take it")}
              </Button>
              <Button size="sm" onClick={() => setAsked(null)}>
                {t("Not yet")}
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" onClick={() => setAsked(free.id)}>
            {t("Take {piece} for free", { piece: named(free) })}
          </Button>
        ))}
      {choose.error && (
        <p role="alert" className="text-live">
          {supportError(choose.error)}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" variant="primary" disabled={!canSave} onClick={onSave}>
          {t("Save the look")}
        </Button>
        {onReset && (
          <Button size="sm" variant="ghost" onClick={onReset}>
            {t("Undo changes")}
          </Button>
        )}
      </div>
    </div>
  );
}

const GRID = "grid grid-cols-[repeat(auto-fill,minmax(104px,1fr))] gap-2";
const tile = (on: boolean) =>
  cn(
    "flex w-full flex-col gap-1.5 rounded-xl p-1.5 text-left ring-1 transition-shadow",
    on ? "bg-hover ring-paper" : "bg-ink/40 ring-white/[0.06] hover:ring-seam-strong",
  );
/** What peeks out of the folder of flags. */
const FOLDER = ["cz", "sk", "jp"];

function Pieces(props: {
  slot: LookSlot;
  look: Look;
  name: string;
  owned: readonly string[];
  /** The file of the person's own background. */
  own: string | null;
  onPick(piece: string): void;
  onFlags(): void;
}) {
  const { slot, look, name, owned, own, onPick, onFlags } = props;
  const pieces = useMemo(() => {
    const has = (piece: LookPiece) => piece.gain === "basic" || owned.includes(piece.id);
    // Their own background shows once there is one; the upload stands above.
    return LOOKS.filter((piece) => piece.slot === slot && (piece.gain !== "upload" || has(piece)))
      .map((piece) => ({ piece, has: has(piece) }))
      .sort((a, b) => Number(b.has) - Number(a.has) || ORDER.indexOf(a.piece.rarity) - ORDER.indexOf(b.piece.rarity));
  }, [slot, owned]);
  return (
    <ul className={GRID}>
      {slot === "name" && (
        <li>
          <button type="button" onClick={onFlags} className={tile(look.flag !== null && look.nameColor)}>
            <span className="grid h-16 w-full place-items-center overflow-hidden rounded-lg bg-graphite">
              {look.flag ? (
                <span
                  className="max-w-full truncate px-1.5 text-sm font-bold"
                  style={lookNameCss({ ...look, nameColor: true }) ?? undefined}
                >
                  {name}
                </span>
              ) : (
                <span aria-hidden className="flex -space-x-2">
                  {FOLDER.map((code) => (
                    <img key={code} src={`/flags/${code}.svg`} alt="" className="h-5 w-7 rounded-[3px] ring-2 ring-graphite" />
                  ))}
                </span>
              )}
            </span>
            <span className="flex w-full items-center gap-1 px-0.5 text-2xs leading-tight text-paper">
              <Folder aria-hidden className="size-3 shrink-0" />
              {t("Flags")}
              <span className="ml-auto text-fog tabular">{FLAGS.length}</span>
            </span>
          </button>
        </li>
      )}
      {pieces.map(({ piece, has }) => {
        const id = piece.id.slice(slot.length + 1);
        const on = look[slot] === id && !(slot === "name" && (look.flag || !look.nameColor));
        return (
          <li key={piece.id}>
            <button type="button" aria-pressed={on} onClick={() => onPick(id)} className={tile(on)}>
              <span className="grid h-16 w-full place-items-center overflow-hidden rounded-lg bg-graphite">
                {piece.gain === "upload" && own ? (
                  <span className="relative block size-full">
                    <OwnBackground id={own} waiting crop={cropOf(look, own)} />
                  </span>
                ) : (
                  <Sample slot={slot} id={id} look={look} name={name} />
                )}
              </span>
              <span className="w-full px-0.5 text-2xs leading-tight">
                <span className="block truncate text-paper">{t(piece.label)}</span>
                {!has && !piece.rarity && (
                  <span className="mt-0.5 flex items-center gap-1 text-mist">
                    <Lock aria-label={t("Not yours yet")} className="size-2.5" />
                    {t("After {count} days", { count: Number(piece.gain.split(":")[1]) })}
                  </span>
                )}
                {!has && piece.rarity && (
                  <span className="mt-0.5 flex items-center gap-1" style={{ color: RARITY[piece.rarity].color }}>
                    <Lock aria-label={t("Not yours yet")} className="size-2.5" />
                    {t(RARITY[piece.rarity].label)}
                  </span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** How the last upload stands; null when there is none. Others see it only when the saved look wears it. */
export function uploadStatus({ look, background }: Pick<MySupport, "look" | "background">): string | null {
  const worn = look?.background === "own";
  switch (background?.status) {
    case "pending":
      return worn
        ? t("Waiting for approval. Only you see it until then.")
        : t("Waiting for approval. For others to see it then, choose Your own and save the look.");
    case "approved":
      return worn ? t("Approved. Everybody sees it.") : t("Approved. For others to see it, choose Your own and save the look.");
    case "rejected":
      return t("It was not approved. You can upload another one.");
    case "removed":
      return t("It was taken down. You can upload another one.");
    default:
      return null;
  }
}

/** The person's own picture or video: upload, how it stands, delete. `children` place it on the card. */
function OwnUpload(props: {
  me: MySupport;
  active: boolean;
  onWear(background: string): void;
  onRefresh(): Promise<void>;
  children: ReactNode;
}) {
  const { me, active, onWear, onRefresh, children } = props;
  const input = useRef<HTMLInputElement>(null);
  const [done, setDone] = useState(0);
  const upload = useMutation({
    mutationFn: async (file: File) => {
      setDone(0);
      await uploadBackground(file, setDone);
      await onRefresh();
      onWear("own");
    },
  });
  const remove = useMutation({ mutationFn: removeBackground, onSuccess: () => onWear("gradient"), onSettled: onRefresh });
  const busy = upload.isPending || remove.isPending;
  const error = upload.error ?? remove.error;
  const status = uploadStatus(me);
  return (
    <div className="mb-4 flex flex-col gap-2 rounded-xl bg-ink/40 p-3 ring-1 ring-white/[0.06]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[0.8125rem] text-paper">{t("Your own background")}</span>
        <span className="flex gap-2">
          {me.background && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => remove.mutate()}>
              {t("Delete")}
            </Button>
          )}
          {active && (
            <Button size="sm" disabled={busy} onClick={() => input.current?.click()}>
              {t("Choose a file")}
            </Button>
          )}
        </span>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept=".gif,.webp,.png,.jpg,.jpeg,.mp4,.webm"
        onChange={(event) => {
          const file = event.target.files?.[0];
          // The same file may be chosen again after an error.
          event.target.value = "";
          if (!file) return;
          remove.reset();
          upload.mutate(file);
        }}
      />
      {!upload.isPending && children}
      {upload.isPending ? (
        <div role="status" className="flex flex-col gap-1.5 text-2xs text-mist">
          {t("Preparing and uploading. A video takes up to 8 seconds…")}
          <span aria-hidden className="block h-1 overflow-hidden rounded-full bg-hover">
            <span className="block h-full origin-left rounded-full bg-signal" style={{ transform: `scaleX(${done})` }} />
          </span>
        </div>
      ) : (
        <p className="text-2xs leading-snug text-fog">
          {status ??
            t("GIF, WebP, PNG, JPG, MP4 or WebM up to 10 MB. The first 8 seconds are used, without sound. We approve each one first.")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-xs text-live">
          {backgroundError(error)}
        </p>
      )}
    </div>
  );
}

const HEAD: CSSProperties = { background: "linear-gradient(135deg, var(--color-seam-strong), var(--color-raised))" };

/** A small still of one piece, in the colours chosen now. */
export function Sample({ slot, id, look, name }: { slot: LookSlot; id: string; look: Look; name: string }): ReactElement | null {
  const uid = useId();
  switch (slot) {
    case "palette": {
      const { a, b } = PALETTES[id as PaletteId];
      return (
        <span
          className="grid size-full place-items-center"
          style={{ background: `linear-gradient(120deg, ${a}40, transparent 45% 55%, ${b}40)` }}
        >
          <SupporterHeart tier={1} palette={id as PaletteId} className="size-8" />
        </span>
      );
    }
    case "name":
      return (
        <span
          className="max-w-full truncate px-1.5 text-sm font-bold"
          style={lookNameCss({ ...look, name: id, flag: null, nameColor: true }) ?? undefined}
        >
          {name}
        </span>
      );
    case "ornament": {
      const parts = ART[id];
      const art = "absolute -inset-[27px] size-[90px] max-w-none";
      return (
        <span className="relative block size-9">
          {parts?.includes("ornament-back") && <img src={`/looks/${id}-ornament-back.svg`} alt="" draggable={false} className={art} />}
          <span className="absolute inset-0 rounded-full" style={HEAD} />
          {parts?.includes("ornament") && <img src={`/looks/${id}-ornament.svg`} alt="" draggable={false} className={art} />}
          <span className="absolute -inset-[16.5px]">
            <SimpleOrnament kind={id} palette={look.palette} tier={4} id={uid} />
          </span>
        </span>
      );
    }
    case "frame": {
      const parts = ART[id];
      const art = "absolute inset-0 size-full";
      return (
        <span className="relative block aspect-[520/440] h-[60px]">
          {parts?.includes("frame-back") && <img src={`/looks/${id}-frame-back.svg`} alt="" draggable={false} className={art} />}
          <span className="absolute top-[21.4%] right-[13.5%] bottom-[13.6%] left-[13.5%] rounded-[3px] bg-raised" />
          {parts && <img src={`/looks/${id}-frame.svg`} alt="" draggable={false} className={art} />}
        </span>
      );
    }
    case "background": {
      const file = LOOPS[id];
      if (file) return <img src={`/looks/${file}.webp`} alt="" loading="lazy" draggable={false} className="size-full object-cover" />;
      if (id === "none") return null;
      const { a, b } = PALETTES[look.palette];
      return (
        <span className="block size-full" style={{ background: `linear-gradient(120deg, ${a}40, ${b}40)` }}>
          <SimpleBackground kind={id} palette={look.palette} id={uid} />
        </span>
      );
    }
  }
}

/** The folder of flags among the names: every country, with the name painted in its flag. */
function Flags(props: { value: string | null; name: string; look: Look; onPick(flag: string): void; onBack(): void }) {
  const { value, name, look, onPick, onBack } = props;
  const [query, setQuery] = useState("");
  const wanted = useDeferredValue(query.trim().toLowerCase());
  const language = getLanguage();
  const countries = useMemo(() => {
    const names = new Intl.DisplayNames([language], { type: "region" });
    return FLAGS.map((code) => ({ code, name: names.of(code.toUpperCase()) ?? code })).sort((a, b) =>
      a.name.localeCompare(b.name, language),
    );
  }, [language]);
  const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const found = wanted ? countries.filter((country) => country.code === wanted || plain(country.name).includes(plain(wanted))) : countries;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <Button size="sm" onClick={onBack}>
          <ArrowLeft animateOnHover className="size-3.5" />
          {t("All names")}
        </Button>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search a country")}
          aria-label={t("Search a country")}
          className="h-8 min-w-0 flex-1 rounded-lg border border-seam bg-ink px-2.5 text-xs text-paper outline-none placeholder:text-fog focus-visible:border-signal-line"
        />
      </div>
      {found.length === 0 && <p className="text-2xs text-fog">{t("No country found.")}</p>}
      <ul className={GRID}>
        {found.map((country) => (
          // Tiles out of sight are not drawn, so their flags load only when somebody scrolls to them.
          <li key={country.code} className="[contain-intrinsic-size:auto_96px] [content-visibility:auto]">
            <button
              type="button"
              aria-pressed={country.code === value}
              onClick={() => onPick(country.code)}
              className={cn(tile(country.code === value), "ring-inset")}
            >
              <span className="grid h-16 w-full place-items-center overflow-hidden rounded-lg bg-graphite">
                <span
                  className="max-w-full truncate px-1.5 text-sm font-bold"
                  style={lookNameCss({ ...look, flag: country.code, nameColor: true }) ?? undefined}
                >
                  {name}
                </span>
              </span>
              <span className="flex w-full items-center gap-1 px-0.5 text-2xs leading-tight text-paper">
                <img src={`/flags/${country.code}.svg`} alt="" loading="lazy" className="h-2.5 w-3.5 shrink-0 rounded-[2px]" />
                <span className="truncate" title={country.name}>
                  {country.name}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Extras({ look, onChange }: { look: Look; onChange(changes: Partial<Look>): void }) {
  return (
    <div className="flex flex-col gap-3.5">
      <SwitchRow
        label={t("Time supported")}
        hint={t("Five steps with the number of days")}
        checked={look.showDays}
        onChange={(showDays) => onChange({ showDays })}
      />
      <SwitchRow
        label={t("My number")}
        hint={t("Which supporter you are, counted from the first")}
        checked={look.showNumber}
        onChange={(showNumber) => onChange({ showNumber })}
      />
      <SwitchRow
        label={t("Light")}
        hint={t("Sweeps over the card when somebody points at it")}
        checked={look.sheen}
        onChange={(sheen) => onChange({ sheen })}
      />
    </div>
  );
}

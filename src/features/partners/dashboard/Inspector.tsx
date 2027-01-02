/** What can be set on the selected block: what it says, and how it looks. */
import { useState, type ReactNode } from "react";
import { Minus, Plus, Shield, Trash2, X } from "lucide-react";
import { Button } from "@/components/Button";
import { Segmented } from "@/components/PageKit";
import { Select } from "@/components/Select";
import { Switch } from "@/components/Switch";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { BlockIcon } from "../layout/BlockIcon";
import { BlockView, isEmpty } from "../layout/BlockView";
import { PaintContext, type BlockContext } from "../layout/blocks/parts";
import { PLATFORM_COLOR, platformIcon, platformName } from "../layout/blocks/platforms";
import { weekdayName } from "../layout/blocks/Schedule";
import { COLS } from "../layout/grid";
import { blockProblem, LINK_PLATFORMS, platformHost } from "../layout/links";
import { paintOn } from "../layout/LayoutGrid";
import { isCard, paintPlace, paintProps } from "../layout/paint";
import { BLOCKS, homeZone, type Block, type BlockOf, type Style } from "../layout/schema";
import { AlignField } from "./AlignField";
import { NO_ROOM } from "./BlockDnd";
import { GAP, ROW } from "./blockDrag";
import { TypeIcon } from "./BlockPalette";
import { WIDE_PX } from "./Canvas";
import { ClipField } from "./ClipField";
import { useDraft, withStyle } from "./draft";
import { AREA, Field, Heading, INPUT, SQUARE } from "./fields";
import { IconPicker } from "./IconPicker";
import { say } from "./notice";
import { PicturePicker } from "./OwnPictures";
import { Color, PictureButton, Slider, StyleFields } from "./StyleFields";
import { withModerators } from "./team";
import { describeError, toKickError } from "@/kick/errors";
import { getChannelModerators } from "@/kick/unofficial/modTools";

/** Left empty, an optional field is not saved at all and the block uses SideKick's own text. */
const optional = (value: string) => value || undefined;

type Pick = { optional: boolean; onPick(icon: string | undefined): void };

export function Inspector({ ctx, hasDiscord }: { ctx: BlockContext; hasDiscord: boolean }) {
  const block = useDraft((s) => s.content.layout.blocks.find((b) => b.id === s.selected));
  const [tab, setTab] = useState<"content" | "look">("content");
  return (
    <aside
      aria-label={t("Selected block")}
      className="flex w-72 shrink-0 flex-col gap-4 overflow-y-auto rounded-2xl bg-graphite p-4 [scrollbar-width:none] @max-[960px]/dash:order-first @max-[960px]/dash:not-group-data-selected/dash:hidden"
    >
      {block ? (
        <>
          <Button size="sm" className="hidden self-start @max-[960px]/dash:flex" onClick={() => useDraft.getState().select(null)}>
            {t("Add a block")}
          </Button>
          <h2 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-paper">
            <TypeIcon type={block.type} className="text-mist" />
            {t(BLOCKS[block.type].label)}
          </h2>
          <Segmented<"content" | "look">
            value={tab}
            onChange={setTab}
            label={t("Selected block")}
            options={[
              { value: "content", label: t("Content") },
              { value: "look", label: t("Look") },
            ]}
          />
          {tab === "content" ? (
            <Content key={block.id} block={block} slug={ctx.slug} hasDiscord={hasDiscord} />
          ) : (
            <>
              <Looks block={block} ctx={ctx} />
              <AlignField block={block} />
              <BlockColors block={block} />
            </>
          )}
          <Button size="sm" className="self-start text-alert" onClick={() => useDraft.getState().remove(block.id)}>
            <Trash2 className="size-3.5" />
            {t("Remove the block")}
          </Button>
        </>
      ) : (
        <div className="flex flex-col gap-3 text-[0.8125rem] leading-relaxed text-mist">
          <h2 className="text-[0.9375rem] font-semibold text-paper">{t("No block is selected")}</h2>
          <p>{t("Click a block to change what it says and how it looks.")}</p>
          <p>{t("Drag a block to move it, pull its corner to resize it. Empty space stays where you leave it.")}</p>
          <p className="text-fog">{t("On the keyboard: arrows move the block, Shift with arrows resizes it, Delete removes it.")}</p>
        </div>
      )}
    </aside>
  );
}

/** What a block without any rows shows in the previews, so that its looks can be told apart. */
const sampleRows = (type: Block["type"]): object => {
  if (type === "links")
    return {
      rows: [
        { platform: "youtube", label: "YouTube", url: "https://youtube.com" },
        { platform: "instagram", label: "Instagram", url: "https://instagram.com" },
      ],
    };
  if (type === "list") return PRESETS["Chat rules"]!();
  if (type === "friends") return { rows: [{ slug: "kick" }] };
  if (type === "card") return { title: t("Title"), text: t("Text") };
  if (type === "team") return { rows: [{ name: t("Name"), role: t("Role") }] };
  return {};
};

function Looks({ block, ctx }: { block: Block; ctx: BlockContext }) {
  const { setLook, move } = useDraft.getState();
  const layout = useDraft((s) => s.content.layout);
  const paintOf = paintOn(layout, layout.page && paintPlace(layout.page));
  const column = (WIDE_PX + GAP) / COLS;
  const shown = (isEmpty(block) ? { ...block, ...sampleRows(block.type) } : block) as Block;
  const step = (label: string, side: "w" | "h", less: string, more: string) => (
    <div className="flex items-center gap-1 text-[0.8125rem] text-mist">
      <span className="flex-1">{label}</span>
      <button type="button" aria-label={less} onClick={() => resize(side, -1)} className={SQUARE}>
        <Minus className="size-4" />
      </button>
      <span className="w-7 text-center font-semibold text-paper tabular">{block[side]}</span>
      <button type="button" aria-label={more} onClick={() => resize(side, 1)} className={SQUARE}>
        <Plus className="size-4" />
      </button>
    </div>
  );
  const resize = (side: "w" | "h", by: number) => move(block.id, { [side]: block[side] + by }) || say(t(NO_ROOM));
  return (
    <>
      <div className="flex flex-col gap-3">
        {BLOCKS[block.type].looks.map((look) => {
          const width = look.w * column - GAP;
          const height = look.h * (ROW + GAP) - GAP;
          const scale = Math.min(1, 240 / width);
          const on = block.look === look.name;
          const preview = { ...shown, look: look.name, w: look.w, h: look.h } as Block;
          const painted = paintOf(preview);
          const { style: colors, ...colorData } = paintProps(painted);
          return (
            <button
              key={look.name}
              type="button"
              aria-pressed={on}
              onClick={() => setLook(block.id, look.name) || say(t(NO_ROOM))}
              className={cn(
                "flex flex-col gap-2 rounded-2xl p-2 text-left text-xs transition-colors duration-150",
                on ? "bg-signal-soft text-paper" : "text-mist hover:bg-hover hover:text-paper",
              )}
            >
              <span inert className="pointer-events-none block w-full overflow-hidden rounded-xl bg-ink" style={{ height: height * scale }}>
                <span
                  {...colorData}
                  className="mx-auto block [&>*]:bg-raised"
                  style={{ ...colors, width, height, transform: `scale(${scale})`, transformOrigin: scale === 1 ? "50% 0" : "0 0" }}
                >
                  <PaintContext value={painted}>
                    <BlockView block={preview} ctx={ctx} />
                  </PaintContext>
                </span>
              </span>
              <span className="px-1 font-medium">{t(look.label)}</span>
            </button>
          );
        })}
      </div>
      <section className="flex flex-col gap-1">
        <Heading className="px-0">{t("Size")}</Heading>
        {step(t("Width"), "w", t("Narrower"), t("Wider"))}
        {step(t("Height"), "h", t("Lower"), t("Higher"))}
      </section>
    </>
  );
}

/** The colours of this block only. What is left alone follows the look of all the blocks (Appearance). */
function BlockColors({ block }: { block: Block }) {
  const layout = useDraft((s) => s.content.layout);
  const painted = paintOn(layout, layout.page && paintPlace(layout.page))(block);
  const set = (style: Style | undefined) => useDraft.getState().update(block.id, { style });
  return (
    <section className="flex flex-col gap-2">
      <Heading className="px-0">{t("Colours of this block")}</Heading>
      <StyleFields
        style={block.style}
        onChange={(change) => set(withStyle(block.style, change))}
        kinds={["color", "gradient", "picture", "none"]}
        extras={["opacity", "text", "accent", "button", "radius"]}
        fallback={t("Like the other blocks")}
        inherited={{ radius: layout.theme?.radius, opacity: block.style?.bgType || isCard(block) ? undefined : layout.theme?.opacity }}
        problem={painted.problem}
      />
      {block.style && (
        <Button size="sm" className="self-start" onClick={() => set(undefined)}>
          {t("Like the other blocks")}
        </Button>
      )}
    </section>
  );
}

/** A place that shows an icon and lets the partner choose another. */
function IconField({ icon, label, onClick }: { icon: string | undefined; label: string; onClick(): void }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className={cn(SQUARE, "bg-raised text-paper")}>
      {icon ? <BlockIcon name={icon} /> : <Plus className="size-4 text-fog" />}
    </button>
  );
}

function Content({ block, slug, hasDiscord }: { block: Block; slug: string; hasDiscord: boolean }) {
  const [picking, setPicking] = useState<Pick | null>(null);
  const set = (change: object) => useDraft.getState().update(block.id, change);
  const problem = blockProblem(block);
  const title = (placeholder = "") => (
    <div className="flex flex-col gap-1.5 text-xs text-mist">
      {t("Title")}
      <div className="flex gap-1.5">
        <IconField
          icon={block.titleIcon}
          label={t("Icon by the title")}
          onClick={() => setPicking({ optional: true, onPick: (titleIcon) => set({ titleIcon }) })}
        />
        <input
          aria-label={t("Title")}
          value={block.title ?? ""}
          maxLength={60}
          placeholder={placeholder}
          onChange={(e) => set({ title: optional(e.target.value) })}
          className={INPUT}
        />
      </div>
    </div>
  );
  return (
    <div className="flex flex-col gap-4">
      <Fields block={block} slug={slug} set={set} title={title} pick={setPicking} hasDiscord={hasDiscord} />
      {problem && <p className="text-xs text-alert">{t(problem)}</p>}
      {picking && (
        <IconPicker
          optional={picking.optional}
          onClose={() => setPicking(null)}
          onPick={(icon) => {
            picking.onPick(icon);
            setPicking(null);
          }}
        />
      )}
    </div>
  );
}

interface FieldsProps {
  slug: string;
  block: Block;
  set(change: object): void;
  title(placeholder?: string): ReactNode;
  pick(pick: Pick): void;
  hasDiscord: boolean;
}

function Fields({ block, slug, set, title, pick, hasDiscord }: FieldsProps) {
  const text = (label: string, key: string, maxLength: number, placeholder = "", hint?: string) => (
    <Field label={label} hint={hint}>
      <input
        value={(block as unknown as Record<string, string | undefined>)[key] ?? ""}
        maxLength={maxLength}
        placeholder={placeholder}
        onChange={(e) => set({ [key]: optional(e.target.value) })}
        className={INPUT}
      />
    </Field>
  );
  const choice = <T extends string | number>(label: string, key: string, options: [T, string][]) => (
    <div className="flex flex-col gap-1.5 text-xs text-mist">
      {label}
      <Select
        value={(block as unknown as Record<string, T>)[key]!}
        label={label}
        onChange={(value) => set({ [key]: value })}
        options={options.map(([value, name]) => ({ value, label: name }))}
        className="h-9 w-full rounded-xl"
      />
    </div>
  );
  const counts = (...numbers: number[]) => numbers.map((n): [number, string] => [n, String(n)]);
  const toggle = (label: string, key: string) => (
    <label className="flex items-center justify-between gap-3 text-[0.8125rem] text-mist">
      {label}
      <Switch checked={(block as unknown as Record<string, boolean>)[key]!} onChange={(on) => set({ [key]: on })} />
    </label>
  );
  switch (block.type) {
    case "card":
      return (
        <>
          {title()}
          <Field label={t("Description")}>
            <textarea value={block.text} maxLength={500} rows={4} onChange={(e) => set({ text: e.target.value })} className={AREA} />
          </Field>
          <BannerPicture block={block} set={set} />
          {block.picture && !block.title && (
            <Field label={t("What is on the picture")} hint={t("Read out to viewers who cannot see it.")}>
              <input value={block.alt ?? ""} maxLength={120} onChange={(e) => set({ alt: optional(e.target.value) })} className={INPUT} />
            </Field>
          )}
          <div className="text-xs text-mist">
            {!block.picture && (
              <Color
                label={t("Banner colour")}
                value={block.bg}
                usual="#1d1d20"
                clear
                onChange={(bg) => set({ bg, dark: undefined, ...(!bg && { bg2: undefined }) })}
              />
            )}
            {block.bg && !block.picture && (
              <Color label={t("Blends into")} value={block.bg2} usual={block.bg} clear onChange={(bg2) => set({ bg2 })} />
            )}
            <Color label={t("Text on the banner")} value={block.ink} usual="#ffffff" clear onChange={(ink) => set({ ink })} />
          </div>
          {block.look === "banner" && (
            <>
              <label className="flex items-center justify-between gap-3 text-[0.8125rem] text-mist">
                {t("Set the banner's height")}
                <Switch checked={block.height !== undefined} onChange={(on) => set({ height: on ? 120 : undefined })} />
              </label>
              {block.height !== undefined && (
                <input
                  type="range"
                  aria-label={t("Banner height")}
                  min={48}
                  max={240}
                  value={block.height}
                  onChange={(e) => set({ height: Number(e.target.value) })}
                  className="w-full cursor-pointer accent-signal"
                />
              )}
            </>
          )}
          <Field label={t("Link, optional")} hint={t("The whole card then opens it.")}>
            <input
              type="url"
              value={block.url ?? ""}
              maxLength={500}
              placeholder="https://"
              onChange={(e) => set({ url: optional(e.target.value.trim()) })}
              className={INPUT}
            />
          </Field>
          {block.url && text(t("Text of the link"), "cta", 24, t("Open"))}
        </>
      );
    case "game":
      return (
        <>
          {text(t("Text above the game"), "title", 60, t("Playing now"))}
          {toggle(t("Show earlier games too"), "past")}
          <p className="text-xs leading-snug text-fog">{t("Off stream it shows the last game.")}</p>
        </>
      );
    case "goals":
      return (
        <>
          {title()}
          <p className="text-xs leading-snug text-fog">
            {t("The goals come from your Kick dashboard. While this block is here, they are not in the header.")}
          </p>
        </>
      );
    case "clip":
      return (
        <>
          {text(t("Title"), "title", 60, t("The name of the clip"))}
          <ClipField slug={slug} clip={block.clip} onChange={(clip) => set({ clip })} />
        </>
      );
    case "gallery":
      return (
        <>
          {title(t("Clips"))}
          {choice(t("Which clips"), "sort", [
            ["week", t("Most watched this week")],
            ["newest", t("The newest")],
          ])}
          {choice(t("How many"), "count", counts(3, 4, 6))}
        </>
      );
    case "recordings":
      return (
        <>
          {title(t("Latest streams"))}
          {choice(t("How many"), "count", counts(3, 4, 6))}
        </>
      );
    case "supporters":
      return (
        <>
          {title(block.source === "kicks" ? t("Top KICKs gifters") : t("Top sub gifters"))}
          {choice(t("What counts"), "source", [
            ["subs", t("Gifted subs")],
            ["kicks", "KICKs"],
          ])}
          {choice(t("Time"), "period", [
            ["week", t("This week")],
            ["month", t("This month")],
            ["allTime", t("All time")],
          ])}
          {block.look === "list" && choice(t("How many"), "count", counts(3, 5, 10))}
          <p className="text-xs leading-snug text-fog">{t("A board you turned off on Kick stays empty here.")}</p>
        </>
      );
    case "friends":
      return (
        <>
          {title(t("Befriended streamers"))}
          {toggle(t("Live ones first"), "liveFirst")}
          <Rows rows={block.rows} max={12} empty={{ slug: "" }} add={t("Add a streamer")} onChange={(rows) => set({ rows })}>
            {(row, change, remove) => (
              <div className="flex gap-1">
                <input
                  value={row.slug}
                  maxLength={100}
                  placeholder={t("Name on Kick")}
                  aria-label={t("Name on Kick")}
                  // A pasted address is as good as the name.
                  onChange={(e) => change({ slug: e.target.value.trim().replace(/^(https:\/\/)?(www\.)?kick\.com\/([^/?#]*).*$/i, "$3") })}
                  className={INPUT}
                />
                {remove}
              </div>
            )}
          </Rows>
        </>
      );
    case "emotes":
      return (
        <>
          {title(t("Emotes"))}
          {choice(t("Which emotes"), "source", [
            ["all", t("Kick and 7TV")],
            ["kick", "Kick"],
            ["7tv", "7TV"],
          ])}
        </>
      );
    case "spotify":
      return (
        <>
          {title(t("Now playing"))}
          {text(t("When nothing plays"), "idle", 60, t("Nothing is playing right now"))}
          <p className={cn("text-xs leading-snug", hasDiscord ? "text-fog" : "text-alert")}>
            {hasDiscord
              ? t("The song comes from the connected Discord.")
              : t("No Discord is connected, so no song will show. The partner connects it in Settings → SideKick Partner.")}
          </p>
        </>
      );
    case "blerp":
      return text(t("Text"), "text", 60, t("Send a sound to the stream"), t("The Blerp page is set on the left, under Outside the grid."));
    case "text":
      return (
        <>
          {title()}
          <Field label={t("Text")}>
            <textarea value={block.text} maxLength={500} rows={5} onChange={(e) => set({ text: e.target.value })} className={AREA} />
          </Field>
        </>
      );
    case "link":
    case "discord": {
      const discord = block.type === "discord";
      const icon = block.icon ?? (discord ? "brand:discord" : "lucide:Link");
      return (
        <>
          <div className="flex flex-col gap-1.5 text-xs text-mist">
            {t("Label")}
            <div className="flex gap-1.5">
              <IconField
                icon={icon}
                label={t("Change the icon")}
                onClick={() => pick({ optional: false, onPick: (chosen) => set({ icon: chosen }) })}
              />
              <input
                aria-label={t("Label")}
                value={block.label}
                maxLength={40}
                onChange={(e) => set({ label: e.target.value })}
                className={INPUT}
              />
            </div>
          </div>
          <Field label={discord ? t("Invite") : t("Address")}>
            <input
              type="url"
              value={block.url}
              maxLength={500}
              placeholder={discord ? "https://discord.gg/" : "https://"}
              onChange={(e) => set({ url: e.target.value.trim() })}
              className={INPUT}
            />
          </Field>
          {block.look === "card" && text(t("Text on the button"), "cta", 24, discord ? t("Join") : t("Open"))}
        </>
      );
    }
    case "countdown":
      return (
        <>
          {title()}
          <Field label={t("Date and time")}>
            <input
              type="datetime-local"
              value={toLocal(block.at)}
              onChange={(e) => set({ at: fromLocal(e.target.value) })}
              className={INPUT}
            />
          </Field>
          {text(t("When it is over"), "done", 60, t("It's here!"))}
        </>
      );
    case "code":
      return (
        <>
          {text(t("What the viewer gets"), "value", 16, t("−10 % or Free delivery"))}
          {title()}
          <Field label={t("Code")}>
            <input value={block.code} maxLength={30} onChange={(e) => set({ code: e.target.value })} className={INPUT} />
          </Field>
          <Field label={t("Shop, optional")}>
            <input
              type="url"
              value={block.url ?? ""}
              maxLength={500}
              placeholder="https://"
              onChange={(e) => set({ url: optional(e.target.value.trim()) })}
              className={INPUT}
            />
          </Field>
          <Field label={t("Last day, optional")}>
            <input
              type="date"
              max="9999-12-31"
              value={block.until?.day ?? ""}
              onChange={(e) => set({ until: e.target.value ? { day: e.target.value, tz: homeZone() } : undefined })}
              className={INPUT}
            />
          </Field>
          <label className="flex items-center justify-between gap-3 text-[0.8125rem] text-mist">
            {t("Mark as an advertisement")}
            <Switch checked={block.ad} onChange={(ad) => set({ ad })} />
          </label>
          <p className="text-2xs leading-snug text-fog">{t("Keep this on when you get something for the code.")}</p>
        </>
      );
    case "links":
      return <LinkRows block={block} set={set} title={title} pick={pick} />;
    case "list":
      return <ListRows block={block} set={set} title={title} pick={pick} />;
    case "schedule":
      return <ScheduleRows block={block} set={set} title={title} text={text} />;
    case "faq":
      return (
        <>
          {title(t("Questions"))}
          <Rows rows={block.rows} max={10} empty={{ q: "", a: "" }} add={t("Add a question")} onChange={(rows) => set({ rows })}>
            {(row, change, remove) => (
              <>
                <div className="flex gap-1">
                  <input
                    value={row.q}
                    maxLength={100}
                    placeholder={t("Question")}
                    aria-label={t("Question")}
                    onChange={(e) => change({ q: e.target.value })}
                    className={INPUT}
                  />
                  {remove}
                </div>
                <textarea
                  value={row.a}
                  maxLength={500}
                  rows={3}
                  placeholder={t("Answer")}
                  aria-label={t("Answer")}
                  onChange={(e) => change({ a: e.target.value })}
                  className={AREA}
                />
              </>
            )}
          </Rows>
        </>
      );
    case "team":
      return (
        <>
          {title(t("Team"))}
          <Rows rows={block.rows} max={MAX_TEAM} empty={{ name: "", role: "" }} add={t("Add a person")} onChange={(rows) => set({ rows })}>
            {(row, change, remove) => (
              <div className="flex gap-1">
                <input
                  value={row.name}
                  maxLength={40}
                  placeholder={t("Name")}
                  aria-label={t("Name")}
                  onChange={(e) => change({ name: e.target.value })}
                  className={INPUT}
                />
                <input
                  value={row.role}
                  maxLength={40}
                  placeholder={t("Role")}
                  aria-label={t("Role")}
                  onChange={(e) => change({ role: e.target.value })}
                  className={INPUT}
                />
                {remove}
              </div>
            )}
          </Rows>
          <LoadModerators slug={slug} blockId={block.id} />
        </>
      );
  }
}

function BannerPicture({ block, set }: { block: BlockOf<"card">; set(change: object): void }) {
  const [picking, setPicking] = useState(false);
  const { picture, dark = 0, focus = 50 } = block;
  return (
    <div className="flex flex-col gap-3 text-[0.8125rem] text-mist">
      <PictureButton picture={picture} onClick={() => setPicking(true)} />
      {picture && (
        <>
          <Slider label={t("Darkening")} value={dark} max={100} unit=" %" onChange={(value) => set({ dark: value })} />
          <Slider label={t("Which part is seen")} value={focus} max={100} unit=" %" onChange={(value) => set({ focus: value })} />
          <Button
            size="sm"
            className="self-start"
            onClick={() => set({ picture: undefined, dark: undefined, focus: undefined, alt: undefined })}
          >
            {t("Without a picture")}
          </Button>
        </>
      )}
      {picking && (
        <PicturePicker
          onClose={() => setPicking(false)}
          onPick={(chosen, bg) => {
            // A picture alone may have words of its own, so it is darkened only under ours.
            set({ picture: chosen, bg, bg2: undefined, dark: block.dark ?? (block.title ? 40 : 0) });
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

/** The server takes no more people (server/api/_layout.js). */
const MAX_TEAM = 12;

function LoadModerators({ slug, blockId }: { slug: string; blockId: string }) {
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try {
      const names = await getChannelModerators(slug);
      // The team as it is now: it may have changed while Kick was answering.
      const block = useDraft.getState().content.layout.blocks.find((b) => b.id === blockId);
      if (block?.type !== "team") return;
      const { rows, left } = withModerators(block.rows, names, t("Moderator"), MAX_TEAM);
      useDraft.getState().update(blockId, { rows });
      if (names.length === 0) say(t("The channel has no moderators."));
      else if (left > 0) say(t("The team is full, {count} moderators did not fit.", { count: left }));
      else say(t("The moderators are in the team."));
    } catch (error) {
      say(toKickError(error).status === 403 ? t("Kick shows the moderators only to the streamer.") : describeError(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button size="sm" className="self-start" disabled={busy} onClick={() => void load()}>
      <Shield className="size-3.5" />
      {t("Load the channel's moderators")}
    </Button>
  );
}

/** The rows of a block, each with its fields and a cross, and a button for one more. */
function Rows<T extends object>({
  rows,
  max,
  empty,
  add,
  onChange,
  children,
}: {
  rows: readonly T[];
  max: number;
  empty: T;
  add: string;
  onChange(rows: T[]): void;
  children(row: T, change: (part: Partial<T>) => void, remove: ReactNode): ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      {rows.map((row, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          {children(
            row,
            (part) => onChange(rows.map((r, n) => (n === i ? { ...r, ...part } : r))),
            <button type="button" aria-label={t("Remove")} onClick={() => onChange(rows.filter((_, n) => n !== i))} className={SQUARE}>
              <X className="size-4" />
            </button>,
          )}
        </div>
      ))}
      {rows.length < max && (
        <Button size="sm" className="self-start" onClick={() => onChange([...rows, empty])}>
          <Plus className="size-3.5" />
          {add}
        </Button>
      )}
    </div>
  );
}

interface RowsProps<T extends "links" | "list" | "schedule"> {
  block: BlockOf<T>;
  set(change: object): void;
  title(placeholder?: string): ReactNode;
}

function LinkRows({ block, set, title, pick }: RowsProps<"links"> & { pick(pick: Pick): void }) {
  return (
    <>
      {title()}
      <Rows
        rows={block.rows}
        max={10}
        empty={{ platform: "youtube", label: "", url: "" }}
        add={t("Add a link")}
        onChange={(rows) => set({ rows })}
      >
        {(row, change, remove) => (
          <>
            <div className="flex gap-1.5">
              <IconField
                icon={row.icon ?? platformIcon(row.platform)}
                label={t("Change the icon")}
                onClick={() => pick({ optional: true, onPick: (icon) => change({ icon }) })}
              />
              <Select
                value={row.platform}
                label={t("Network")}
                onChange={(platform) => change({ platform })}
                options={LINK_PLATFORMS.map((platform) => ({ value: platform, label: t(platformName(platform)) }))}
                className="h-9 min-w-0 flex-1 rounded-xl"
              />
              {remove}
            </div>
            <input
              type="url"
              value={row.url}
              maxLength={500}
              placeholder="https://"
              aria-label={t("Address")}
              onChange={(e) => change({ url: e.target.value.trim() })}
              className={INPUT}
            />
            {row.url && !platformHost(row.platform, row.url) && (
              <span className="text-2xs text-alert">{t("The address has to start with https:// and belong to the chosen network.")}</span>
            )}
            <input
              value={row.label}
              maxLength={40}
              placeholder={t("Label, such as the channel's name")}
              aria-label={t("Label")}
              onChange={(e) => change({ label: e.target.value })}
              className={INPUT}
            />
            <Color
              label={t("Own colour")}
              value={row.color}
              usual={PLATFORM_COLOR[row.platform] ?? "#232326"}
              clear
              onChange={(color) => change({ color })}
            />
            {(block.look === "list" || block.look === "brand" || block.look === "cards") && (
              <input
                value={row.note ?? ""}
                maxLength={60}
                placeholder={t("Small text, optional")}
                aria-label={t("Small text, optional")}
                onChange={(e) => change({ note: optional(e.target.value) })}
                className={INPUT}
              />
            )}
          </>
        )}
      </Rows>
    </>
  );
}

const PRESETS: Record<string, () => { title: string; rows: BlockOf<"list">["rows"] }> = {
  "PC and setup": () => ({
    title: t("My PC"),
    rows: [
      { name: t("Processor"), value: "", icon: "lucide:Cpu" },
      { name: t("Graphics card"), value: "", icon: "lucide:Gpu" },
      { name: t("Microphone"), value: "", icon: "lucide:Mic" },
      { name: t("Keyboard"), value: "", icon: "lucide:Keyboard" },
    ],
  }),
  "Chat rules": () => ({
    title: t("Chat rules"),
    rows: [
      { name: "1", value: t("Be nice to each other") },
      { name: "2", value: t("No spoilers") },
      { name: "3", value: t("No advertising") },
    ],
  }),
  "Chat commands": () => ({
    title: t("Chat commands"),
    rows: [
      { name: "!discord", value: t("Invite to the Discord") },
      { name: "!song", value: t("What is playing") },
    ],
  }),
};

function ListRows({ block, set, title, pick }: RowsProps<"list"> & { pick(pick: Pick): void }) {
  return (
    <>
      {title()}
      {block.rows.length === 0 && (
        <div className="flex flex-col gap-1.5 text-xs text-mist">
          {t("Start with")}
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(PRESETS).map(([name, preset]) => (
              <Button key={name} size="sm" onClick={() => set(preset())}>
                {t(name)}
              </Button>
            ))}
          </div>
        </div>
      )}
      <Rows rows={block.rows} max={20} empty={{ name: "", value: "" }} add={t("Add a row")} onChange={(rows) => set({ rows })}>
        {(row, change, remove) => (
          <div className="flex gap-1">
            <IconField
              icon={row.icon}
              label={t("Icon of the row")}
              onClick={() => pick({ optional: true, onPick: (icon) => change({ icon }) })}
            />
            <input
              value={row.name}
              maxLength={40}
              placeholder={t("Name")}
              aria-label={t("Name")}
              onChange={(e) => change({ name: e.target.value })}
              className={cn(INPUT, "basis-2/5 px-2")}
            />
            <input
              value={row.value}
              maxLength={120}
              placeholder={t("Value")}
              aria-label={t("Value")}
              onChange={(e) => change({ value: e.target.value })}
              className={cn(INPUT, "basis-3/5 px-2")}
            />
            {remove}
          </div>
        )}
      </Rows>
    </>
  );
}

function ScheduleRows({
  block,
  set,
  title,
  text,
}: RowsProps<"schedule"> & { text(label: string, key: string, max: number, placeholder?: string): ReactNode }) {
  const here = homeZone();
  return (
    <>
      {title(t("Stream schedule"))}
      <Rows
        rows={block.rows}
        max={14}
        empty={{ day: 0, start: "18:00", end: "22:00" }}
        add={t("Add a stream")}
        onChange={(rows) => set({ rows })}
      >
        {(row, change, remove) => (
          <>
            <div className="flex gap-1">
              <Select
                value={row.day}
                label={t("Day")}
                onChange={(day) => change({ day })}
                options={Array.from({ length: 7 }, (_, day) => ({ value: day, label: weekdayName(day) }))}
                className="h-9 flex-1 rounded-xl"
              />
              {remove}
            </div>
            <div className="flex gap-1">
              <input
                type="time"
                value={row.start}
                aria-label={t("Start")}
                onChange={(e) => change({ start: e.target.value })}
                className={cn(INPUT, "px-2")}
              />
              <input
                type="time"
                value={row.end ?? ""}
                aria-label={t("End, optional")}
                onChange={(e) => change({ end: optional(e.target.value) })}
                className={cn(INPUT, "px-2")}
              />
            </div>
            <input
              value={row.title ?? ""}
              maxLength={60}
              placeholder={t("Name, optional")}
              aria-label={t("Name, optional")}
              onChange={(e) => change({ title: optional(e.target.value) })}
              className={INPUT}
            />
          </>
        )}
      </Rows>
      <p className="text-2xs leading-snug text-fog">
        {t("Times are in the zone {zone}. Every viewer sees them in their own.", { zone: block.tz })}{" "}
        {block.tz !== here && (
          <button type="button" onClick={() => set({ tz: here })} className="text-signal hover:underline">
            {t("Change it to {zone}", { zone: here })}
          </button>
        )}
      </p>
      <Field label={t("A break until")} hint={t("The day you are back. Until then the schedule says so.")}>
        <input
          type="date"
          max="9999-12-31"
          value={block.pause ?? ""}
          onChange={(e) => set({ pause: optional(e.target.value) })}
          className={INPUT}
        />
      </Field>
      {text(t("While you are live"), "liveText", 60, t("Live now"))}
      {block.look === "week" && text(t("On a day without a stream"), "freeText", 60, t("free"))}
    </>
  );
}

/** A moment as the field for date and time writes it, in this computer's zone. */
function toLocal(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function fromLocal(value: string): string {
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? "" : at.toISOString();
}

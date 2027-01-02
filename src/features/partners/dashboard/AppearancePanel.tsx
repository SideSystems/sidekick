/** The look of the whole channel: the ready themes, and the colours of the blocks, the page and the chat. */
import { Segmented } from "@/components/PageKit";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { paint, paintPlace } from "../layout/paint";
import { paintChannel } from "../layout/useChannelLook";
import type { ChannelLook } from "../layout/schema";
import { useDraft } from "./draft";
import { Heading } from "./fields";
import { StyleFields } from "./StyleFields";
import { THEMES } from "./themes";

export type LookTab = "theme" | "page" | "chat";

const lookOf = ({ theme, zone, page, chat }: ChannelLook) => JSON.stringify([theme, zone, page, chat]);

export function AppearancePanel({ tab, onTab }: { tab: LookTab; onTab(tab: LookTab): void }) {
  const { layout } = useDraft((s) => s.content);
  const { setStyle, setTheme } = useDraft.getState();
  const page = layout.page && paintPlace(layout.page);
  const zone = layout.zone && paint(layout.zone, page?.under);
  const now = lookOf(layout);
  return (
    <aside
      aria-label={t("Appearance")}
      className="flex w-72 shrink-0 flex-col gap-5 overflow-y-auto rounded-2xl bg-graphite p-4 [scrollbar-width:none]"
    >
      <section className="flex flex-col gap-2">
        <Heading className="px-0">{t("Themes")}</Heading>
        <div className="grid grid-cols-3 gap-1.5">
          {THEMES.map(({ name, look }) => (
            <button
              key={name}
              type="button"
              aria-pressed={now === lookOf(look)}
              onClick={() => setTheme(look)}
              className={cn(
                "flex flex-col gap-1.5 rounded-2xl p-1.5 text-center text-2xs font-medium transition-colors duration-150",
                now === lookOf(look) ? "bg-signal-soft text-paper" : "text-mist hover:bg-hover hover:text-paper",
              )}
            >
              <Swatch look={look} />
              {t(name)}
            </button>
          ))}
        </div>
        <p className="text-2xs leading-snug text-fog">
          {t("A theme sets the blocks, the page and the chat at once. Viewers can turn the background of the page and the chat off.")}
        </p>
      </section>
      <Segmented<LookTab>
        value={tab}
        onChange={onTab}
        label={t("What to colour")}
        options={[
          { value: "theme", label: t("Blocks") },
          { value: "page", label: t("Page") },
          { value: "chat", label: t("Chat") },
        ]}
      />
      {tab === "theme" && (
        <>
          <StyleFields
            style={layout.theme}
            onChange={(change) => setStyle("theme", change)}
            kinds={["color", "gradient", "picture", "none"]}
            extras={["opacity", "text", "accent", "button", "radius"]}
            fallback={t("By the viewer's theme")}
            problem={paint(layout.theme, zone?.under ?? page?.under, page?.under).problem}
          />
          <section className="flex flex-col gap-2">
            <Heading className="px-0">{t("Behind all the blocks")}</Heading>
            <StyleFields
              style={layout.zone}
              onChange={(change) => setStyle("zone", change)}
              kinds={["color", "gradient", "picture"]}
              extras={[]}
              fallback={t("Nothing")}
              problem={null}
            />
          </section>
        </>
      )}
      {tab === "page" && (
        <StyleFields
          style={layout.page}
          onChange={(change) => setStyle("page", change)}
          kinds={["color", "gradient", "picture"]}
          extras={layout.page?.bgType ? ["text"] : []}
          fallback={t("By the viewer's theme")}
          problem={page?.problem ?? null}
        />
      )}
      {tab === "chat" && (
        <StyleFields
          style={layout.chat}
          onChange={(change) => setStyle("chat", change)}
          kinds={["color", "gradient", "picture", "none"]}
          extras={["opacity", "text"]}
          startDark={65}
          fallback={t("By the viewer's theme")}
          problem={(layout.chat && paintChannel(layout, true).chat?.problem) ?? null}
        />
      )}
    </aside>
  );
}

/** The page, a block on it and the chat beside, in the theme's colours. */
function Swatch({ look }: { look: ChannelLook }) {
  const { page, chat } = paintChannel(look, false);
  const block = paint(look.theme, page?.under);
  return (
    <span aria-hidden className="flex h-11 gap-1 overflow-hidden rounded-xl bg-ink p-1.5" style={{ background: page?.background }}>
      <span
        className="flex flex-1 items-end rounded-md bg-graphite p-1"
        style={{ background: block.background, borderRadius: block.radius !== undefined ? block.radius / 2 : undefined }}
      >
        <span className="h-1.5 w-full rounded-full bg-signal" style={{ background: block.vars["--color-signal"] }} />
      </span>
      <span className="w-3.5 rounded-md bg-graphite" style={{ background: chat?.background }} />
    </span>
  );
}

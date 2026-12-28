import { useMutation } from "@tanstack/react-query";
import { useState, type ReactElement, type ReactNode } from "react";
import { openSettings } from "@/app/ui";
import { Button } from "@/components/Button";
import { Panel } from "@/components/Panel";
import { useSession } from "@/features/auth/session";
import { DotHeading } from "@/features/home/DotHeading";
import { useSideTheme } from "@/app/side/sideTheme";
import { t } from "@/i18n";
import { cn } from "@/lib/cn";
import { Chances } from "./BoxOpening";
import { useMyBoxes } from "./boxTime";
import { brandLines } from "./brandLine";
import { CardPreview } from "./CardPreview";
import { lookNameCss, PALETTES, type Look, type PaletteId, type Tier } from "./looks";
import { openShop, ownPreview, supportCopy, supportError, useMySupport } from "./mySupport";
import { sample, wholeSet } from "./samples";
import { SupporterHeart } from "./SupporterHeart";
import { ThanksNames, useThanks } from "./Thanks";

/** What supporting SideKick is and what it brings. Paying happens on the website, managing in the settings. */
export function SupportPage(): ReactElement {
  return (
    <Panel>
      <div className="@container/page">
        <Hero />
        <InChat />
        <Cards />
        <Growing />
        <Box />
        <People />
        <Closing />
      </div>
    </Panel>
  );
}

const TITLE = "font-display text-[2.5rem] leading-[1.08] font-bold tracking-[-0.035em] text-balance text-paper";
const TEXT = "text-[0.9375rem] leading-relaxed text-mist";

function Part({ dark, className, children }: { dark?: boolean; className?: string; children: ReactNode }) {
  return (
    <section className={cn("px-12 py-20 @max-[760px]/page:px-6 @max-[760px]/page:py-14", dark && "bg-ink/60", className)}>
      {children}
    </section>
  );
}

/** Whether they support now. What the app remembers answers until the server does. */
function useMine() {
  const { data: me } = useMySupport();
  const { earns } = useMyBoxes();
  return { me, supports: me ? me.activeUntil !== null : earns };
}

function SupportNow() {
  const open = useMutation({ mutationFn: openShop });
  return (
    <>
      <Button variant="primary" className="px-6" disabled={open.isPending} onClick={() => open.mutate()}>
        {t("Support development")}
      </Button>
      {open.error && (
        <p role="alert" className="order-last basis-full text-xs text-live">
          {supportError(open.error)}
        </p>
      )}
    </>
  );
}

function Hero() {
  const { me, supports } = useMine();
  const user = useSession((s) => s.user);
  const [palette, setPalette] = useState<PaletteId>("sidekick");
  const shown = supports ? ownPreview(me) : sample(402, { palette, background: "echo" });
  // A frame reaches past the card, so it needs more room beside the words.
  const framed = shown.look.frame !== "none";
  const side = useSideTheme();
  return (
    <Part
      className={cn(
        "grid min-h-[min(66vh,620px)] items-center gap-x-14 gap-y-14",
        framed || supports ? "@[1060px]/page:grid-cols-[minmax(0,1fr)_auto]" : "@[860px]/page:grid-cols-[minmax(0,1fr)_auto]",
      )}
    >
      <div>
        {side ? (
          <DotHeading
            id={supports ? "supporter" : "support"}
            lines={supports ? brandLines(t("You help build SideKick.")) : [...brandLines(t("Help build SideKick.")), [t("Be seen.")]]}
            max="4.5rem"
            className="leading-[1.12]"
          />
        ) : (
          <h1 className="font-display text-[clamp(2.75rem,6cqw,4.5rem)] leading-[1.02] font-bold tracking-[-0.045em] text-paper">
            {supports ? (
              t("You help build SideKick.")
            ) : (
              <>
                {t("Help build SideKick.")}
                <br />
                {t("Be seen.")}
              </>
            )}
          </h1>
        )}
        <p className="mt-6 max-w-[46ch] text-lg leading-relaxed text-mist">
          {supports
            ? me && [supportCopy(me).title, supportCopy(me).line].filter(Boolean).join(". ")
            : t(
                "Your support pays for developing the app, its servers and a steady supply of white Monster. SideKick stays free for everybody, and as a thank-you you get a heart, a coloured name and a card that others see.",
              )}
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
          {supports ? (
            <Button variant="primary" className="px-6" onClick={() => openSettings("support")}>
              {t("My look and boxes")}
            </Button>
          ) : (
            <>
              <SupportNow />
              <span className="text-[0.8125rem] text-fog">{t("From $3 a month. Opens in your browser.")}</span>
            </>
          )}
        </div>
      </div>
      <div className="flex flex-col items-center gap-6">
        <div className={cn(framed && "px-16 py-20")}>
          <CardPreview supporter={shown} name={user?.name ?? "NightOwl"} avatarUrl={user?.avatarUrl ?? null} scale={1.1} />
        </div>
        {!supports && (
          <div role="group" aria-label={t("Try the colours")} className="flex gap-0.5">
            {(Object.keys(PALETTES) as PaletteId[]).map((id) => (
              <button
                key={id}
                type="button"
                aria-label={t(PALETTES[id].label)}
                title={t(PALETTES[id].label)}
                aria-pressed={id === palette}
                onClick={() => setPalette(id)}
                className={cn(
                  "grid size-8 place-items-center rounded-lg transition-colors duration-150",
                  id === palette ? "bg-white/[0.14]" : "hover:bg-white/[0.07]",
                )}
              >
                <SupporterHeart tier={1} palette={id} className="size-[18px]" />
              </button>
            ))}
          </div>
        )}
      </div>
    </Part>
  );
}

const LINES: readonly { name: string; tier: Tier; look: Partial<Look> | null; text: string }[] = [
  { name: "Tygrik", tier: 0, look: { palette: "sunset" }, text: "that jump again" },
  { name: "jenda", tier: 0, look: null, text: "hi everyone" },
  { name: "", tier: 3, look: {}, text: "today is the day, wish me luck" },
  { name: "Krystalka", tier: 4, look: { palette: "raspberry" }, text: "clean run, well played" },
  { name: "Ryska_Liska", tier: 1, look: { palette: "forest", name: "halves" }, text: "when is the next tournament?" },
];

function InChat() {
  const myName = useSession((s) => s.user?.name) ?? "NightOwl";
  return (
    <Part dark className="grid items-center gap-x-16 gap-y-10 @[760px]/page:grid-cols-2">
      <div>
        <h2 className={TITLE}>{t("Nobody overlooks you in chat.")}</h2>
        <p className={cn(TEXT, "mt-5 max-w-[52ch]")}>
          {t("A heart goes before your name and the name itself wears your colours. People with SideKick see it on Kick and on Twitch.")}
        </p>
      </div>
      <ul className="overflow-hidden rounded-xl bg-graphite py-3 text-[0.9375rem] ring-1 ring-white/[0.06]">
        {LINES.map(({ name, tier, look, text }) => {
          const worn = look && sample(1, look).look;
          return (
            <li key={name} className={cn("flex items-center gap-1.5 px-5 py-2", name === "" && "bg-white/[0.06] text-[1.0625rem]")}>
              {worn && <SupporterHeart tier={tier} palette={worn.palette} className="size-[1.2em] shrink-0" />}
              <span className="min-w-0 truncate text-paper">
                <span className="font-semibold" style={(worn && lookNameCss(worn)) ?? { color: "#ff8c5a" }}>
                  {name || myName}
                </span>
                : {t(text)}
              </span>
            </li>
          );
        })}
      </ul>
    </Part>
  );
}

const CARDS = [
  { name: "DrakoBijec", days: 811, look: wholeSet("dragon", "lava") },
  { name: "Krystalka", days: 402, look: wholeSet("koi", "ocean") },
  { name: "Tygrik", days: 214, look: wholeSet("samurai", "raspberry") },
  { name: "micka_", days: 126, look: { palette: "sunset", background: "contours", ornament: "dial" } },
  { name: "Modrak", days: 402, look: { palette: "candy", background: "guilloche", ornament: "ring" } },
  { name: "Honza_CZ", days: 214, look: { palette: "ice", background: "bars", ornament: "wings" } },
] satisfies { name: string; days: number; look: Partial<Look> }[];

function Cards() {
  return (
    <Part>
      <h2 className={TITLE}>{t("A card of your own.")}</h2>
      <p className={cn(TEXT, "mt-4 max-w-[60ch]")}>
        {t("It opens when somebody clicks you in chat. You put the background, the frame and the colours together.")}{" "}
        {t("You can also upload a GIF or a video. We approve it before others see it.")}
      </p>
      <ul className="mt-20 grid justify-items-center gap-x-6 gap-y-16 @[700px]/page:grid-cols-2 @[1260px]/page:grid-cols-3">
        {CARDS.map(({ name, days, look }) => (
          <li key={name}>
            <CardPreview supporter={sample(days, look)} name={name} avatarUrl={null} scale={0.76} />
          </li>
        ))}
      </ul>
      <p className="mt-16 text-center text-lg text-paper">{t("And plenty more. New ones keep coming.")}</p>
    </Part>
  );
}

const TIMES = ["The start", "3 months", "Half a year", "1 year", "2 years"];

function Growing() {
  return (
    <Part dark className="grid items-center gap-x-16 gap-y-12 @[760px]/page:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div>
        <h2 className={TITLE}>{t("The heart grows with you.")}</h2>
        <p className={cn(TEXT, "mt-5 max-w-[48ch]")}>
          {t("All the time you ever supported counts. If you take a break, the heart turns grey but the time stays yours.")}
        </p>
      </div>
      <ol className="grid grid-cols-5 gap-2">
        {TIMES.map((time, tier) => (
          <li key={time} className="flex flex-col items-center gap-4 text-center text-[0.8125rem] text-mist">
            <SupporterHeart tier={tier as Tier} palette="sidekick" className="w-full max-w-[92px]" />
            {t(time)}
          </li>
        ))}
      </ol>
    </Part>
  );
}

function Box() {
  return (
    <Part className="grid items-center gap-x-16 gap-y-10 @[760px]/page:grid-cols-2">
      <div>
        <h2 className={TITLE}>{t("A box every day.")}</h2>
        <p className={cn(TEXT, "mt-5 max-w-[52ch]")}>
          {t("An hour of streams or chat earns you a box. There is always something in it that you don't have yet.")}
        </p>
        <p className={cn(TEXT, "mt-4 max-w-[52ch]")}>
          {t("Boxes are not for sale, everybody has the same chances and a day you skip costs nothing.")}
        </p>
      </div>
      <div className="flex flex-col items-center gap-8">
        <SupporterHeart tier={1} palette="sidekick" className="size-[200px]" />
        <Chances />
      </div>
    </Part>
  );
}

function People() {
  const thanks = useThanks();
  if (!thanks) return null;
  return (
    <Part dark>
      <h2 className={TITLE}>{t("They support SideKick")}</h2>
      {thanks.people.length > 0 ? (
        <div className="mt-10">
          <ThanksNames thanks={thanks} large />
        </div>
      ) : (
        <p className={cn(TEXT, "mt-5 max-w-[52ch]")}>{t("Nobody is here yet. You can be the first.")}</p>
      )}
    </Part>
  );
}

function Closing() {
  const { supports } = useMine();
  return (
    <Part className="flex flex-col items-start gap-6">
      <h2 className={TITLE}>{t("Nothing gets locked.")}</h2>
      <p className={cn(TEXT, "max-w-[62ch]")}>
        {t(
          "Every feature and theme that is free today stays free. Support adds only looks, and the money goes to developing SideKick and running its servers.",
        )}
      </p>
      {!supports && <SupportNow />}
    </Part>
  );
}

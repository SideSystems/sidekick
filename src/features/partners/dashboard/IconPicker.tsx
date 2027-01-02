import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/Button";
import { Segmented } from "@/components/PageKit";
import { SOCIAL_NAMES } from "@/components/SocialIcon";
import { t } from "@/i18n";
import { BlockIcon, loadIcons, loadLogos } from "../layout/BlockIcon";
import { Heading, INPUT, Modal } from "./fields";
import { searchIcons, searchLogos } from "./iconSearch";
import { OwnPictures } from "./OwnPictures";

const BRANDS: Entry[] = Object.entries({ kick: "Kick", ...SOCIAL_NAMES }).map(([id, title]) => [`brand:${id}`, title]);
const FAVOURITES =
  "Heart Star Gift Gamepad2 Joystick Swords Trophy Crown Flame Zap Rocket Skull Ghost Music Headphones Mic Camera Video Tv Monitor Cpu Keyboard Mouse Shirt ShoppingBag ShoppingCart Coins Wallet Ticket Calendar Clock Bell MessageCircle Mail Users Book Map Coffee Pizza Cat Dog Car Plane Sun Moon Sparkles Link Globe".split(
    " ",
  );
const FIRST = 240;
const MORE = 400;

type Entry = readonly [name: string, label: string];

function Icons({ entries, onPick }: { entries: readonly Entry[]; onPick(icon: string): void }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-1">
      {entries.map(([name, label]) => (
        <button
          key={name}
          type="button"
          title={label}
          aria-label={label}
          onClick={() => onPick(name)}
          className="grid h-10 place-items-center rounded-xl text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
        >
          <BlockIcon name={name} className="size-[18px]" />
        </button>
      ))}
    </div>
  );
}

const general = (names: readonly string[]): Entry[] => names.map((n) => [`lucide:${n}`, n]);

/** Every icon there is: the partner's own, the ones streamers use most and all the rest, and on the other tab the logos of brands. `onPick` gets undefined for none. */
export function IconPicker({ optional, onPick, onClose }: { optional: boolean; onPick(icon: string | undefined): void; onClose(): void }) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<"icons" | "logos">("icons");
  const [all, setAll] = useState<string[]>([]);
  const [logos, setLogos] = useState<Entry[]>([]);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(FIRST);
  useEffect(() => {
    loadIcons().then(
      (icons) => setAll(Object.keys(icons)),
      () => setFailed(true),
    );
    // Those of BRANDS are there already, under their own names.
    loadLogos().then(
      (found) =>
        setLogos(
          Object.entries(found)
            .filter(([slug]) => !BRANDS.some(([name]) => name === `brand:${slug}`))
            .map(([slug, { title }]) => [`logo:${slug}`, title]),
        ),
      () => setFailed(true),
    );
  }, []);
  const searching = query.trim() !== "";
  const icons = useMemo(() => general(searchIcons(query, all)), [query, all]);
  const brands = useMemo(() => searchLogos(query, [...BRANDS, ...logos]), [query, logos]);
  // A search that finds nothing on this tab shows the other one.
  const other = chosen === "icons" ? brands : icons;
  const tab =
    (chosen === "icons" ? icons : brands).length === 0 && other.length > 0 && searching ? (chosen === "icons" ? "logos" : "icons") : chosen;
  const found = tab === "icons" ? icons : brands;
  return (
    <Modal title={t("Choose an icon")} onClose={onClose} className="h-[640px] w-[560px]">
      <div className="flex gap-2">
        <input
          autoFocus
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(FIRST);
          }}
          placeholder={t("Search: heart, game, music…")}
          aria-label={t("Search icons")}
          className={INPUT}
        />
        {optional && <Button onClick={() => onPick(undefined)}>{t("No icon")}</Button>}
      </div>
      <Segmented<"icons" | "logos">
        value={tab}
        onChange={(next) => {
          setChosen(next);
          setShown(FIRST);
        }}
        label={t("Choose an icon")}
        options={[
          { value: "icons", label: t("Icons"), count: searching ? icons.length : undefined },
          { value: "logos", label: t("Logos"), count: searching ? brands.length : undefined },
        ]}
      />
      <div
        key={tab}
        className="-mx-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 [scrollbar-width:thin]"
        onScroll={({ currentTarget: el }) => {
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 300 && shown < found.length) setShown(shown + MORE);
        }}
      >
        {!searching && tab === "icons" && <OwnPictures kind="icon" onPick={onPick} />}
        {!searching && tab === "icons" && all.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <Heading>{t("Popular with streamers")}</Heading>
            <Icons entries={general(FAVOURITES.filter((n) => all.includes(n)))} onPick={onPick} />
          </section>
        )}
        {found.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <Heading aside={found.length}>{tab === "icons" ? t("All icons") : t("Networks and brands")}</Heading>
            <Icons entries={found.slice(0, shown)} onPick={onPick} />
          </section>
        )}
        {failed && <p className="text-[0.8125rem] text-alert">{t("The icons could not be loaded.")}</p>}
        {searching && !failed && found.length === 0 && (
          <p className="py-10 text-center text-[0.8125rem] text-fog">{t("Nothing like that here. Try another word.")}</p>
        )}
      </div>
    </Modal>
  );
}

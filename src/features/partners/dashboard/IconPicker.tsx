import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/Button";
import { SOCIAL_NAMES } from "@/components/SocialIcon";
import { t } from "@/i18n";
import { BlockIcon, loadIcons } from "../layout/BlockIcon";
import { Heading, INPUT, Modal } from "./fields";
import { searchIcons } from "./iconSearch";
import { OwnPictures } from "./OwnPictures";

const BRANDS = ["kick", ...Object.keys(SOCIAL_NAMES)];
const FAVOURITES =
  "Heart Star Gift Gamepad2 Joystick Swords Trophy Crown Flame Zap Rocket Skull Ghost Music Headphones Mic Camera Video Tv Monitor Cpu Keyboard Mouse Shirt ShoppingBag ShoppingCart Coins Wallet Ticket Calendar Clock Bell MessageCircle Mail Users Book Map Coffee Pizza Cat Dog Car Plane Sun Moon Sparkles Link Globe".split(
    " ",
  );
const FIRST = 240;
const MORE = 400;

function Icons({ names, onPick }: { names: readonly string[]; onPick(icon: string): void }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(40px,1fr))] gap-1">
      {names.map((name) => {
        const plain = name.slice(name.indexOf(":") + 1);
        return (
          <button
            key={name}
            type="button"
            title={plain}
            aria-label={plain}
            onClick={() => onPick(name)}
            className="grid h-10 place-items-center rounded-xl text-mist transition-colors duration-150 hover:bg-hover hover:text-paper"
          >
            <BlockIcon name={name} className="size-[18px]" />
          </button>
        );
      })}
    </div>
  );
}

/** Every icon there is: brands, the ones streamers use most, and all the rest. `onPick` gets undefined for none. */
export function IconPicker({ optional, onPick, onClose }: { optional: boolean; onPick(icon: string | undefined): void; onClose(): void }) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(FIRST);
  useEffect(() => {
    loadIcons().then(
      (icons) => setAll(Object.keys(icons)),
      () => setFailed(true),
    );
  }, []);
  const searching = query.trim() !== "";
  const brands = useMemo(() => searchIcons(query, BRANDS).map((n) => `brand:${n}`), [query]);
  const found = useMemo(() => searchIcons(query, all).map((n) => `lucide:${n}`), [query, all]);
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
      <div
        className="-mx-2 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 [scrollbar-width:thin]"
        onScroll={({ currentTarget: el }) => {
          if (el.scrollTop + el.clientHeight > el.scrollHeight - 300 && shown < found.length) setShown(shown + MORE);
        }}
      >
        {!searching && <OwnPictures kind="icon" onPick={onPick} />}
        {brands.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <Heading>{t("Networks and brands")}</Heading>
            <Icons names={brands} onPick={onPick} />
          </section>
        )}
        {!searching && all.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <Heading>{t("Popular with streamers")}</Heading>
            <Icons names={FAVOURITES.filter((n) => all.includes(n)).map((n) => `lucide:${n}`)} onPick={onPick} />
          </section>
        )}
        {found.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <Heading aside={found.length}>{t("All icons")}</Heading>
            <Icons names={found.slice(0, shown)} onPick={onPick} />
          </section>
        )}
        {failed && <p className="text-[0.8125rem] text-alert">{t("The icons could not be loaded.")}</p>}
        {searching && !failed && brands.length + found.length === 0 && (
          <p className="py-10 text-center text-[0.8125rem] text-fog">{t("Nothing like that here. Try another word.")}</p>
        )}
      </div>
    </Modal>
  );
}

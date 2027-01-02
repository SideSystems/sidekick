import blerpLogo from "@/assets/blerp.png";
import { call } from "@/lib/ipc";
import { usePartnerSwitches } from "@/features/partners/partners";
import { t } from "@/i18n";

/** Opens the channel's Blerp sound page in a window of its own. Only the logo's mark shows; the word slides out on hover. */
export function BlerpButton({ slug }: { slug: string }) {
  const { blerpHidden, blerpName } = usePartnerSwitches(slug);
  if (blerpHidden) return null;
  return (
    <button
      type="button"
      onClick={() => void call("blerp_open", { slug, name: blerpName }).catch(() => undefined)}
      aria-label={t("Blerp sounds")}
      title={t("Blerp sounds")}
      className="group/blerp flex h-7 shrink-0 items-center rounded-md px-2 opacity-70 transition-[opacity,background-color] duration-150 hover:bg-hover hover:opacity-100 focus-visible:opacity-100"
    >
      {/* The logo is 544×143: its mark takes the first ~22px at this height, so the word is the part that slides out. */}
      <span className="block w-[22px] overflow-hidden motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out group-hover/blerp:w-[76px] group-focus-visible/blerp:w-[76px]">
        <img src={blerpLogo} alt="" className="h-5 w-[76px] max-w-none" draggable={false} />
      </span>
    </button>
  );
}

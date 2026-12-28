import { MousePointer2 } from "lucide-react";
import { mountLazyOverlay } from "@/app/lazyOverlays";
import { closeSettings } from "@/app/ui";
import { CardPreview } from "@/features/supporters/CardPreview";
import { lookNameCss, PALETTES } from "@/features/supporters/looks";
import { sample, wholeSet } from "@/features/supporters/samples";
import { SupporterHeart } from "@/features/supporters/SupporterHeart";
import { TipDialog } from "@/features/wizard/TipDialog";
import { createTip } from "@/features/wizard/tipStore";
import { useActs } from "@/features/wizard/useActs";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";

const STORAGE_KEY = "supporters-welcome";

const tip = createTip({
  key: STORAGE_KEY,
  // The SIDEKICK theme's announcement, which goes on to the rest; it has no preview of its own here.
  next: (preview) => {
    if (!preview) void import("./SideKickThemeWelcome").then((m) => m.offerSideKickThemeWelcome());
  },
});

/** Right after the release notes of the update that brought SideKick Supporters, once. */
export const offerSupportersWelcome = tip.offer;
export const playSupportersWelcome = tip.play;

/** A plain name in chat gets its heart and colours, a click on it opens the card, and a box brings the card a new look. */
const ACTS = [
  ["plain", 1100],
  ["heart", 1700],
  ["reach", 800],
  ["click", 300],
  ["card", 2200],
  ["box", 1300],
  ["burst", 350],
  ["new", 3200],
  ["reset", 600],
] as const;
type Act = (typeof ACTS)[number][0];

const STEP: Record<Act, number> = { plain: 0, heart: 0, reach: 1, click: 1, card: 1, box: 2, burst: 2, new: 2, reset: 0 };

/** Where the pointer is in each act, in % of the demo. */
const AWAY = { left: 34, top: 88 };
const NAME = { left: 10, top: 51 };
const POINTER: Record<Act, { left: number; top: number }> = {
  plain: AWAY,
  heart: AWAY,
  reach: NAME,
  click: NAME,
  card: AWAY,
  box: AWAY,
  burst: AWAY,
  new: AWAY,
  reset: AWAY,
};

const ME = "NightOwl";
const BEFORE = sample(214, { background: "echo" });
const AFTER = sample(214, wholeSet("dragon", "lava"));
const OTHERS = [
  { name: "jenda", color: PALETTES.copper.b, text: "hi everyone" },
  { name: "Modrak", color: PALETTES.ocean.a, text: "that jump again" },
  { name: "Ryska_Liska", color: PALETTES.forest.a, text: "when is the next tournament?" },
  { name: "pan_da", color: PALETTES.candy.a, text: "good night all" },
];

function Line({ name, color, text }: (typeof OTHERS)[number]) {
  return (
    <p className="truncate px-3 text-mist">
      <span className="font-semibold" style={{ color }}>
        {name}
      </span>
      : {t(text)}
    </p>
  );
}

function Demo({ act }: { act: Act }) {
  const dressed = act !== "plain" && act !== "reset";
  const before = act === "card";
  const after = act === "new";
  const box = act === "box";
  return (
    <div aria-hidden className="relative aspect-[16/8.5] w-full overflow-hidden rounded-2xl bg-ink ring-1 ring-white/[0.06]">
      <div className="absolute inset-y-0 left-0 flex w-[42%] flex-col justify-center gap-3.5 border-r border-white/[0.05] bg-graphite/60 text-[0.8125rem]">
        <Line {...OTHERS[0]!} />
        <Line {...OTHERS[1]!} />
        <div className="relative flex items-center bg-white/[0.05] px-3 py-1.5 text-paper">
          <span
            className={cn(
              "overflow-hidden transition-[width,opacity,scale] duration-500 ease-out-quick",
              dressed ? "w-5 scale-100 opacity-100" : "w-0 scale-50 opacity-0",
            )}
          >
            <SupporterHeart tier={2} palette="sidekick" className="size-4 max-w-none" />
          </span>
          {/* Two names over each other: a gradient cannot be eased into a plain colour. */}
          <span className="relative shrink-0 font-semibold">
            <span className={cn("transition-opacity duration-500", dressed && "opacity-0")}>{ME}</span>
            <span
              className={cn("absolute inset-0 transition-opacity duration-500", !dressed && "opacity-0")}
              style={lookNameCss(BEFORE.look) ?? undefined}
            >
              {ME}
            </span>
          </span>
          <span className="truncate">: {t("clean run, well played")}</span>
        </div>
        <Line {...OTHERS[2]!} />
        <Line {...OTHERS[3]!} />
      </div>

      <div className="absolute inset-y-0 right-0 left-[42%]">
        {[
          { supporter: BEFORE, on: before, from: "scale-95" },
          { supporter: AFTER, on: after, from: "scale-75" },
        ].map(({ supporter, on, from }) => (
          <div
            key={supporter.look.background}
            className={cn(
              "absolute inset-0 grid place-items-center transition-[opacity,scale] ease-out-quick",
              on ? "scale-100 opacity-100 duration-500" : cn(from, "opacity-0 duration-150"),
            )}
          >
            <CardPreview supporter={supporter} name={ME} avatarUrl={null} scale={0.62} />
          </div>
        ))}
        {/* The box: the folded heart. It draws itself together and bursts into the new look. */}
        <div
          className={cn(
            "absolute inset-0 grid place-items-center transition-[opacity,scale] ease-out-quick",
            box
              ? "scale-100 opacity-100 duration-500"
              : act === "burst"
                ? "scale-[1.7] opacity-0 duration-300"
                : "scale-75 opacity-0 duration-0",
          )}
        >
          <SupporterHeart tier={1} palette="sidekick" className="size-28" />
        </div>
      </div>

      <div
        className={cn(
          "absolute transition-[left,top,opacity] duration-700 ease-[cubic-bezier(0.45,0,0.2,1)]",
          act === "reset" || act === "burst" || after ? "opacity-0" : "opacity-100",
        )}
        style={{ left: `${POINTER[act].left}%`, top: `${POINTER[act].top}%` }}
      >
        <MousePointer2
          className={cn(
            "size-5 fill-paper text-black drop-shadow-[0_2px_6px_rgb(0_0_0/0.6)] transition-transform duration-150",
            act === "click" && "scale-[0.8]",
          )}
        />
      </div>
    </div>
  );
}

const STEPS = ["A heart and a coloured name in chat", "Your own card when somebody clicks you", "A box every day with another look"];

/** "Support the development of SideKick": what supporters get, played in a small copy of the chat, and the way to the page about it. */
export function SupportersWelcome() {
  const open = tip.useOpen();
  const act = useActs(ACTS, open, "new");
  if (!open) return null;
  return (
    <TipDialog
      eyebrow="New in SideKick"
      title="Support the development of SideKick"
      text="You can now support the development of the app. SideKick stays free for everybody, and as a thank-you others see your support on you."
      steps={STEPS}
      step={STEP[act]}
      note="You find it any time under the heart in the title bar."
      action={{
        label: "See what you get",
        onClick: () => {
          tip.leave();
          closeSettings();
          window.location.hash = "/support";
        },
      }}
      onClose={tip.close}
    >
      <Demo act={act} />
    </TipDialog>
  );
}

mountLazyOverlay("supporters-welcome", SupportersWelcome);

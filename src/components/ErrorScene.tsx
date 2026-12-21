import { useState, type ReactNode } from "react";
import { pick, SCENE_QUIPS, SCENE_TITLES, type SceneKind } from "@/lib/errorScenes";
import { t } from "@/i18n";

/** The pictures in src/assets/memes, by kind of page (see the README there). The patterns must be literals for Vite to find the files. */
const MEMES: Record<SceneKind, string[]> = {
  crash: Object.values(
    import.meta.glob<string>("../assets/memes/crash/*.{png,jpg,jpeg,gif,webp,svg}", { eager: true, query: "?url", import: "default" }),
  ),
  "not-found": Object.values(
    import.meta.glob<string>("../assets/memes/not-found/*.{png,jpg,jpeg,gif,webp,svg}", { eager: true, query: "?url", import: "default" }),
  ),
};

/** Drawn for a page with no picture of its own: a keycap that came off, with a bit of smoke. */
function BrokenKey({ kind }: { kind: SceneKind }) {
  return (
    <svg
      viewBox="0 0 160 110"
      className="h-28 w-auto"
      role="img"
      aria-label={kind === "crash" ? t("A broken key") : t("An empty key")}
      fill="none"
    >
      <rect x="30" y="52" width="100" height="46" rx="10" className="fill-raised stroke-seam-strong" strokeWidth="2" />
      <rect
        x="40"
        y="38"
        width="80"
        height="50"
        rx="10"
        className="fill-hover stroke-seam-strong"
        strokeWidth="2"
        transform="rotate(-8 80 63)"
      />
      <path
        d="M78 44 70 62l10 5-8 18"
        className="stroke-alert"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
        transform="rotate(-8 80 63)"
      />
      <path d="M118 36c-6-8 6-12 0-20m14 22c-5-6 5-9 0-16" className="stroke-fog" strokeWidth="2.5" strokeLinecap="round" />
      <text x="80" y="82" textAnchor="middle" className="fill-signal font-mono" fontSize="22" fontWeight="700" transform="rotate(-8 80 63)">
        {kind === "crash" ? t("Esc") : "?"}
      </text>
    </svg>
  );
}

/**
 * The page for something that went wrong or is not there: a picture (one of src/assets/memes, at random), a joke headline, then what
 * actually happened in plain words and what to do about it. Used where a whole page fails; small panels keep a plain Notice.
 */
export function ErrorScene({
  kind,
  children,
  action,
  detail,
}: {
  kind: SceneKind;
  /** What happened and what to do, in plain words. */
  children: ReactNode;
  action?: ReactNode;
  /** The error's own message, kept behind a "Details" link for a bug report. */
  detail?: string;
}) {
  // Chosen once per page shown, so it does not change under the viewer when the app re-renders.
  const [title] = useState(() => pick(SCENE_TITLES[kind]));
  const [quip] = useState(() => pick(SCENE_QUIPS[kind]));
  const [meme] = useState(() => (MEMES[kind].length > 0 ? pick(MEMES[kind]) : null));
  const [broken, setBroken] = useState(false);

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
        {meme && !broken ? (
          <img
            src={meme}
            alt=""
            draggable={false}
            onError={() => setBroken(true)}
            className="max-h-56 max-w-full rounded-2xl object-contain ring-1 ring-white/[0.06]"
          />
        ) : (
          <BrokenKey kind={kind} />
        )}
        <h1 className="font-display text-xl font-semibold tracking-[-0.01em] text-paper">{t(title)}</h1>
        <p className="-mt-2 text-[0.8125rem] text-mist italic">{t(quip)}</p>
        <div className="max-w-prose text-[0.8125rem] text-fog">{children}</div>
        {action}
        {detail && (
          <details className="w-full text-left text-2xs text-fog">
            <summary className="cursor-pointer text-center select-none hover:text-paper">{t("Details")}</summary>
            <pre className="mt-2 max-h-32 overflow-auto rounded-lg bg-ink/70 p-2.5 font-mono break-words whitespace-pre-wrap">
              {detail.slice(0, 400)}
            </pre>
          </details>
        )}
      </div>
    </div>
  );
}

import "./wrapped.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { getLanguage, t } from "@/i18n";
import { useTwitchSession } from "@/platforms/twitch/session";
import { useLibrary } from "@/features/library/library";
import { EDITION_2026, type Edition, type SlideId } from "./editions";
import { loadWrapData, type WrapChannel, type WrapData } from "./wrappedData";
import { summarize, type CollectorType, type WrapFilter, type WrapStats } from "./wrappedStats";
import { captureElement, saveToSidePicker } from "./saveSlide";
import { Check, ImagePlus, LoaderCircle } from "lucide-react";

const W = 405;
const H = 720;
const DAY_MS = 24 * 60 * 60_000;
const DUR: Record<SlideId, number> = {
  intro: 6000,
  collection: 6500,
  quiz: 7000,
  oldest: 7500,
  subs: 7000,
  months: 7000,
  emotes: 7000,
  type: 8500,
  summary: 0,
};

const TYPES: Record<CollectorType, { name: string; text: string }> = {
  guardian: { name: "Loyal guardian", text: "You rarely add new channels, but you stay with yours for years and sub to several." },
  "rookie-hunter": { name: "Rookie hunter", text: "You keep finding new channels. A big part of your list is from this year." },
  "kick-patriot": { name: "Kick patriot", text: "Kick is home. Almost everything you follow streams there." },
  "double-agent": { name: "Double agent", text: "You split your time between Kick and Twitch." },
  "sub-collector": { name: "Sub collector", text: "Your subs add up to more than a year. Streamers know you." },
  explorer: { name: "Explorer", text: "A bit of everything and no fixed home yet." },
};

/** SideKick Wrapped: the year so far as full-screen stories, built from the follows, subs and emotes the app can see. */
export function WrappedPage() {
  const twitch = useTwitchSession();
  const twitchId = twitch.phase === "signed-in" ? twitch.userId : null;
  const loaded = useLibrary((s) => s.loaded);
  const [data, setData] = useState<WrapData | null>(null);
  const [progress, setProgress] = useState<[number, number]>([0, 0]);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!loaded) return;
    let live = true;
    loadWrapData(twitchId, (done, total) => live && setProgress([done, total])).then(
      (d) => live && setData(d),
      () => live && setError(true),
    );
    return () => {
      live = false;
    };
  }, [loaded, twitchId]);

  return (
    <div className="flex h-full items-center justify-center overflow-hidden rounded-xl bg-[#0b0b0b]">
      {data ? (
        <Fit>
          <Story data={data} edition={EDITION_2026} />
        </Fit>
      ) : (
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="wr-x wr-blink text-[44px] text-paper">{t("Wrapping your year")}</div>
          <div className="font-mono text-xs text-fog tabular">
            {error
              ? t("Could not load your follows. Try again later.")
              : t("{done} of {total} Kick channels", { done: progress[0], total: progress[1] })}
          </div>
        </div>
      )}
    </div>
  );
}

/** Scales the fixed 405×720 story to the space it has. */
function Fit({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setScale(Math.min(r.width / W, r.height / H));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={ref} className="flex size-full items-center justify-center p-4">
      <div style={{ width: W * scale, height: H * scale }}>
        <div style={{ width: W, height: H, transform: `scale(${scale})`, transformOrigin: "0 0" }}>{children}</div>
      </div>
    </div>
  );
}

function Words({ text, delay = 0.15 }: { text: string; delay?: number }) {
  let i = 0;
  return (
    <>
      {text.split("\n").map((line, l) => (
        <span key={l}>
          {l > 0 && <br />}
          {line.split(" ").map((word, w) => (
            <span key={w}>
              {w > 0 && " "}
              <span className="wr-w">
                <i style={{ animationDelay: `${delay + i++ * 0.07}s` }}>{word}</i>
              </span>
            </span>
          ))}
        </span>
      ))}
    </>
  );
}

function Count({ n, delay, style }: { n: number; delay: number; style?: CSSProperties }) {
  return <div className="wr-x wr-count" style={{ ["--wr-n" as string]: n, animationDelay: `${delay}s`, ...style }} />;
}

/** A channel's picture, or its initial on a colour when it has none. */
function Art({ channel, size, bg, ink, radius }: { channel: WrapChannel; size: number; bg: string; ink: string; radius: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <div
      style={{ width: size, height: size, borderRadius: radius, background: bg, color: ink }}
      className="relative flex flex-none items-center justify-center overflow-hidden"
    >
      {channel.avatarUrl && !failed ? (
        <img src={channel.avatarUrl} alt="" draggable={false} className="size-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <span className="wr-x" style={{ fontSize: size * 0.8 }}>
          {channel.name[0]}
        </span>
      )}
    </div>
  );
}

const platformLabel = (c: WrapChannel) => (c.platform === "kick" ? "Kick" : "Twitch");
const years = (ms: number) => (ms / (365.25 * DAY_MS)).toLocaleString(getLanguage(), { maximumFractionDigits: 1 });

function Story({ data, edition }: { data: WrapData; edition: Edition }) {
  const now = useMemo(() => new Date(), []);
  const stats = useMemo(() => summarize(data, "all", now), [data, now]);
  const slides = useMemo(() => {
    const ids: SlideId[] = ["intro", "collection"];
    if (stats.oldest.length >= 1) ids.push("quiz");
    if (stats.oldest.length >= 3) ids.push("oldest");
    if (stats.subs.length) ids.push("subs");
    if (stats.newThisYear) ids.push("months");
    if (stats.emotes.length) ids.push("emotes");
    ids.push("type", "summary");
    return ids;
  }, [stats]);

  const [cur, setCur] = useState(0);
  const [prev, setPrev] = useState(-1);
  const [origin, setOrigin] = useState<[number, number]>([85, 50]);
  const [seq, setSeq] = useState(0);
  const [paused, setPaused] = useState(false);
  const [answer, setAnswer] = useState<number | null>(null);
  const [saving, setSaving] = useState<"idle" | "capturing" | "uploading" | "saved" | "failed">("idle");
  const storyRef = useRef<HTMLDivElement>(null);
  useEffect(() => setSaving("idle"), [cur]);

  const id = slides[cur]!;
  const blocked = id === "quiz" && answer === null;
  const timer = useRef<{
    tm?: ReturnType<typeof setTimeout>;
    rem: number | null;
    t0: number;
    downAt: number;
    hold?: ReturnType<typeof setTimeout>;
  }>({
    rem: null,
    t0: 0,
    downAt: 0,
  });

  const go = (i: number, x: number, y: number) => {
    if (i < 0 || i >= slides.length || i === cur) return;
    timer.current.rem = null;
    setPrev(cur);
    setCur(i);
    setOrigin([x, y]);
    setSeq((s) => s + 1);
  };

  // The story plays itself: each slide its own time, held while paused or while the quiz waits for an answer.
  useEffect(() => {
    const tm = timer.current;
    const d = DUR[id];
    if (!d || paused || blocked) return;
    if (tm.rem == null) tm.rem = d;
    tm.t0 = Date.now();
    tm.tm = setTimeout(() => go(cur + 1, 85, 50), tm.rem);
    return () => {
      clearTimeout(tm.tm);
      if (tm.rem != null) tm.rem -= Date.now() - tm.t0;
    };
    // `go` reads `cur`, which is a dependency already.
  }, [cur, paused, blocked]);

  useEffect(() => {
    if (prev < 0) return;
    const tm = setTimeout(() => setPrev(-1), 900);
    return () => clearTimeout(tm);
  }, [prev, seq]);

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    if (Date.now() - timer.current.downAt > 300) return; // a hold, not a tap
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - r.left) / r.width) * 100);
    const y = Math.round(((e.clientY - r.top) / r.height) * 100);
    if (x < 30) go(cur - 1, x, y);
    else if (!blocked) go(cur + 1, x, y);
  };

  const ink = edition.slides[id].ink;
  const props = { stats, edition, now };

  /** Saves the slide as it is on screen, without the progress bar and this button, to SidePicker. */
  const saveSlide = async () => {
    const story = storyRef.current;
    if (!story) return;
    setSaving("capturing");
    try {
      const picture = await captureElement(story, 18);
      setSaving("uploading");
      await saveToSidePicker(picture, `SideKick Wrapped ${now.getFullYear()} · ${cur + 1}`);
      setSaving("saved");
    } catch {
      setSaving("failed");
    }
  };
  const capturing = saving === "capturing";
  const render = (sid: SlideId) => {
    switch (sid) {
      case "intro":
        return <Intro {...props} />;
      case "collection":
        return <Collection {...props} />;
      case "quiz":
        return (
          <Quiz
            {...props}
            answer={answer}
            onAnswer={(k) => {
              timer.current.rem = null;
              setAnswer(k);
            }}
          />
        );
      case "oldest":
        return <Oldest {...props} />;
      case "subs":
        return <Subs {...props} />;
      case "months":
        return <Months {...props} />;
      case "emotes":
        return <Emotes {...props} />;
      case "type":
        return <Type {...props} />;
      case "summary":
        return <Summary data={data} edition={edition} now={now} />;
    }
  };

  return (
    <div
      ref={storyRef}
      role="region"
      aria-label={t("SideKick Wrapped. Tap right for next, left for back, hold to pause.")}
      tabIndex={0}
      onClick={onClick}
      onPointerDown={() => {
        timer.current.downAt = Date.now();
        clearTimeout(timer.current.hold);
        timer.current.hold = setTimeout(() => setPaused(true), 220);
      }}
      onPointerUp={() => {
        clearTimeout(timer.current.hold);
        setPaused(false);
      }}
      onPointerLeave={() => {
        clearTimeout(timer.current.hold);
        setPaused(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" && !blocked) go(cur + 1, 85, 50);
        else if (e.key === "ArrowLeft") go(cur - 1, 15, 50);
        else if (e.key === " ") {
          e.preventDefault();
          setPaused((p) => !p);
        }
      }}
      className="relative size-full cursor-pointer overflow-hidden rounded-[18px] outline-none select-none"
      style={{ background: edition.slides.intro.bg, touchAction: "manipulation", fontFamily: "var(--font-sans)" }}
    >
      {slides.map((sid, i) =>
        i === cur || i === prev ? (
          <section
            key={sid}
            className={i === cur ? (prev >= 0 ? "wr-layer wr-in" : "wr-layer z-[2]") : "wr-layer wr-out"}
            style={{
              background: edition.slides[sid].bg,
              color: edition.slides[sid].ink,
              ["--x" as string]: `${origin[0]}%`,
              ["--y" as string]: `${origin[1]}%`,
            }}
          >
            {render(sid)}
          </section>
        ) : null,
      )}
      <div
        className="pointer-events-none absolute top-3 right-3 left-3 z-[5] flex gap-1"
        style={{ visibility: capturing ? "hidden" : undefined }}
        aria-hidden
      >
        {slides.map((sid, i) => (
          <div key={sid} className="h-[3px] flex-1 overflow-hidden rounded-sm" style={{ background: `${ink}40` }}>
            <div
              key={i === cur ? seq : undefined}
              className={i === cur && DUR[sid] ? "wr-fill h-full" : "h-full"}
              style={{
                background: ink,
                transform: i < cur || (i === cur && !DUR[sid]) ? "none" : i > cur ? "scaleX(0)" : undefined,
                animationDuration: `${DUR[sid]}ms`,
                animationPlayState: paused || blocked ? "paused" : "running",
              }}
            />
          </div>
        ))}
      </div>
      {id !== "intro" && id !== "summary" && !capturing && (
        <button
          type="button"
          disabled={saving === "uploading" || saving === "saved"}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            void saveSlide();
          }}
          aria-label={t("Save this slide to SidePicker")}
          title={saving === "failed" ? t("Could not save. Try again") : t("Save this slide to SidePicker")}
          className="wr-btn absolute right-4 bottom-4 z-[5] flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-bold backdrop-blur-sm disabled:cursor-default"
          style={{ background: `${ink}1f`, color: ink }}
        >
          {saving === "uploading" ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : saving === "saved" ? (
            <Check className="size-3.5" />
          ) : (
            <ImagePlus className="size-3.5" />
          )}
          {saving === "saved" ? t("Saved") : saving === "failed" ? t("Try again") : "SidePicker"}
        </button>
      )}
      {paused && !capturing && (
        <div
          className="wr-mono absolute top-[19px] right-0 left-0 z-[5] text-center text-[9px] font-bold tracking-[.2em]"
          style={{ color: ink }}
        >
          {t("PAUSED")}
        </div>
      )}
    </div>
  );
}

type SlideProps = { stats: WrapStats; edition: Edition; now: Date };

function Header({ label }: { label: string }) {
  return (
    <div className="wr-hd wr-mono">
      <span>SIDEKICK WRAPPED</span>
      <span>{label}</span>
    </div>
  );
}

const pos = (s: CSSProperties): CSSProperties => ({ position: "absolute", ...s });

function Intro({ edition, now }: SlideProps) {
  const a = edition.accents;
  return (
    <>
      {[a.lime, a.pink, a.blue, a.orange].map((c, i) => (
        <div key={c} className="wr-curtain" style={{ background: c, animationDelay: `${i * 0.12}s` }} />
      ))}
      <div className="wr-pop" style={pos({ left: -50, top: 70, width: 190, height: 190, animationDelay: "1.05s" })}>
        <div className="wr-blob size-full" style={{ background: a.lime }} />
      </div>
      <div className="wr-pop" style={pos({ right: -30, top: 150, width: 150, height: 150, animationDelay: "1.2s" })}>
        <div className="wr-burst wr-spin size-full" style={{ background: a.pink }} />
      </div>
      <div className="wr-pop" style={pos({ left: 30, bottom: -90, width: 240, height: 240, animationDelay: "1.35s" })}>
        <div className="wr-float size-full rounded-full" style={{ background: a.blue }} />
      </div>
      <div className="wr-pop" style={pos({ right: 46, bottom: 150, width: 54, height: 54, animationDelay: "1.5s" })}>
        <div className="wr-spark wr-spinr size-full" style={{ background: a.yellow }} />
      </div>
      <svg style={pos({ right: -10, bottom: 40 })} width="170" height="44" viewBox="0 0 170 44" aria-hidden>
        <path
          className="wr-draw"
          d="M6 22 Q 24 2 42 22 T 78 22 T 114 22 T 150 22"
          fill="none"
          stroke={a.orange}
          strokeWidth="10"
          strokeLinecap="round"
          style={{ animationDelay: "1.6s" }}
        />
      </svg>
      <div className="z-[2] text-center" style={pos({ left: 24, right: 24, top: 236 })}>
        <div className="wr-mono wr-fade text-xs font-bold tracking-[.4em]" style={{ animationDelay: "1s" }}>
          SIDEKICK
        </div>
        <div className="wr-x wr-stretch mt-2.5 text-[58px]" style={{ animationDelay: "1.05s" }}>
          Wrapped
        </div>
        <div
          className="wr-x wr-pop mt-1 text-[180px]"
          style={{
            fontVariationSettings: "'wdth' 72",
            color: "transparent",
            WebkitTextStroke: `2.5px ${edition.slides.intro.ink}`,
            animationDelay: "1.35s",
          }}
        >
          {now.getFullYear()}
        </div>
        <div className="wr-fade mt-3 text-[17px] font-medium" style={{ animationDelay: "1.7s" }}>
          {t("Your year on Kick and Twitch.")}
        </div>
      </div>
      <div className="wr-mono wr-blink z-[2] text-center text-[10px] tracking-[.2em]" style={pos({ left: 0, right: 0, bottom: 30 })}>
        {t("TAP RIGHT · HOLD TO PAUSE")}
      </div>
    </>
  );
}

function Collection({ stats, edition }: SlideProps) {
  const a = edition.accents;
  const kickPct = stats.total ? Math.round((stats.kick / stats.total) * 100) : 0;
  return (
    <>
      <Header label={t("COLLECTION")} />
      <div className="wr-pop" style={pos({ left: 170, top: 190, width: 260, height: 260, animationDelay: ".3s" })}>
        <div className="wr-blob size-full" style={{ background: a.blue }} />
      </div>
      <div className="wr-pop" style={pos({ left: 20, top: 470, width: 46, height: 46, animationDelay: "1.4s" })}>
        <div className="wr-spark wr-spin size-full" style={{ background: a.pink }} />
      </div>
      <div className="wr-x text-[46px]" style={pos({ left: 24, right: 24, top: 84 })}>
        <Words text={t("You follow\nin total")} />
      </div>
      <div style={pos({ left: 18, top: 206 })}>
        <Count n={stats.total} delay={0.5} style={{ fontSize: stats.total > 999 ? 160 : 206, fontVariationSettings: "'wdth' 70" }} />
        <div className="wr-x wr-fade mt-1 text-[52px]" style={{ animationDelay: "1.1s" }}>
          {t("channels")}
        </div>
      </div>
      {stats.newThisYear > 0 && (
        <div
          className="wr-pop wr-mono rounded-full px-3.5 py-2 text-xs font-bold tracking-[.06em]"
          style={pos({
            right: 24,
            top: 470,
            background: edition.slides.collection.ink,
            color: edition.slides.collection.bg,
            animationDelay: "1.6s",
          })}
        >
          {t("+{n} NEW THIS YEAR", { n: stats.newThisYear })}
        </div>
      )}
      <div style={pos({ left: 24, right: 24, bottom: 40 })}>
        <div className="wr-mono wr-fade mb-2.5 flex justify-between text-xs font-bold tracking-[.08em]" style={{ animationDelay: "1.3s" }}>
          <span>KICK {stats.kick}</span>
          <span>TWITCH {stats.twitch}</span>
        </div>
        <div className="flex h-16 gap-1.5">
          {stats.kick > 0 && (
            <div
              className="wr-gx flex items-center rounded-full pl-5"
              style={{
                flex: stats.kick,
                background: edition.slides.collection.ink,
                color: edition.slides.collection.bg,
                animationDelay: "1.3s",
              }}
            >
              <span className="wr-x text-[30px]">{kickPct} %</span>
            </div>
          )}
          {stats.twitch > 0 && (
            <div
              className="wr-gx flex items-center justify-center rounded-full text-white"
              style={{ flex: stats.twitch, background: a.purple, animationDelay: "1.45s" }}
            >
              <span className="wr-x text-[30px]">{100 - kickPct} %</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Quiz({ stats, edition, now, answer, onAnswer }: SlideProps & { answer: number | null; onAnswer(k: number): void }) {
  const first = stats.oldest[0]!;
  const options = useMemo(() => {
    const others = [stats.oldest[Math.floor(stats.oldest.length / 2)], stats.oldest[stats.oldest.length - 1]].filter(
      (c): c is WrapChannel => !!c && c !== first,
    );
    const list = [...new Set(others)].slice(0, 2);
    list.splice(first.slug.length % (list.length + 1), 0, first);
    return list;
  }, [stats, first]);
  const correct = options.indexOf(first);
  const ink = edition.slides.quiz.ink;
  const days = Math.floor((now.getTime() - first.since!) / DAY_MS);
  if (answer === null)
    return (
      <>
        <Header label={t("TIME MACHINE")} />
        <div className="wr-x text-[50px]" style={pos({ left: 24, right: 24, top: 84 })}>
          <Words text={t("Who was your\nvery first\nfollow?")} />
        </div>
        <div className="wr-pop" style={pos({ right: -40, top: 250, width: 120, height: 120, animationDelay: ".6s" })}>
          <div className="wr-burst wr-spin size-full" style={{ background: edition.accents.yellow }} />
        </div>
        <div className="flex flex-col gap-3" style={pos({ left: 24, right: 24, top: 388 })}>
          {options.map((c, k) => (
            <button
              key={c.slug + c.platform}
              type="button"
              className="wr-btn wr-x wr-pop h-16 truncate rounded-full bg-transparent px-6 text-[28px]"
              style={{
                color: ink,
                boxShadow: `inset 0 0 0 3px ${ink}`,
                fontVariationSettings: "'wdth' 70",
                animationDelay: `${0.65 + k * 0.12}s`,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onAnswer(k);
              }}
            >
              {c.name}
            </button>
          ))}
        </div>
        <div
          className="wr-mono wr-fade text-center text-[10px] tracking-[.2em]"
          style={pos({ left: 0, right: 0, bottom: 34, animationDelay: "1.2s" })}
        >
          {t("PICK ONE")}
        </div>
      </>
    );
  return (
    <>
      <Header label={t("TIME MACHINE")} />
      <div className="wr-fade text-lg font-bold" style={pos({ left: 24, right: 24, top: 80 })}>
        {answer === correct ? t("Spot on. You remember.") : t("Not quite. It was this one.")}
      </div>
      <div className="wr-pop" style={pos({ left: 22, top: 130, width: 360, height: 360, animationDelay: ".1s" })}>
        <div className="wr-burst wr-spin size-full" style={{ background: edition.accents.yellow }} />
      </div>
      <div className="wr-pop flex flex-col items-center gap-3" style={pos({ left: 0, right: 0, top: 220, animationDelay: ".35s" })}>
        <Art channel={first} size={96} bg={ink} ink={edition.slides.quiz.bg} radius={48} />
        <div className="wr-x max-w-[330px] truncate text-center text-[48px]" style={{ fontVariationSettings: "'wdth' 62" }}>
          {first.name}
        </div>
      </div>
      <div style={pos({ left: 24, right: 24, bottom: 40 })}>
        <div className="flex items-end gap-3">
          <Count n={days} delay={0.6} style={{ fontSize: 120, fontVariationSettings: "'wdth' 62" }} />
          <div className="wr-x wr-fade pb-2 text-[30px] whitespace-pre-line" style={{ animationDelay: "1.1s" }}>
            {t("days\ntogether")}
          </div>
        </div>
        <div className="wr-mono wr-fade mt-3 text-xs font-bold tracking-[.08em]" style={{ animationDelay: "1.3s" }}>
          {t("FOLLOWING SINCE {date} · {platform}", {
            date: new Date(first.since!).toLocaleDateString(getLanguage()),
            platform: platformLabel(first).toUpperCase(),
          })}
        </div>
      </div>
    </>
  );
}

function Oldest({ stats, edition, now }: SlideProps) {
  const [first, ...rest] = stats.oldest.slice(0, 5);
  const age = (c: WrapChannel) => t("{n} YEARS", { n: years(now.getTime() - c.since!) });
  return (
    <>
      <Header label="TOP 5" />
      <div className="wr-x text-[56px]" style={pos({ left: 24, right: 24, top: 84 })}>
        <Words text={t("Followed\nthe longest")} />
      </div>
      <div className="flex items-center gap-4" style={pos({ left: 24, right: 24, top: 222 })}>
        <div className="wr-pop" style={{ animationDelay: ".35s" }}>
          <Art channel={first!} size={132} bg={edition.accents.lime} ink="#141414" radius={20} />
        </div>
        <div className="wr-fade min-w-0" style={{ animationDelay: ".6s" }}>
          <div className="wr-x text-xl" style={{ color: edition.accents.lime }}>
            #1
          </div>
          <div className="wr-x mt-1 truncate text-[34px]" style={{ fontVariationSettings: "'wdth' 62" }}>
            {first!.name}
          </div>
          <div className="wr-mono mt-2 text-xs font-bold">
            {age(first!)} · {platformLabel(first!).toUpperCase()}
          </div>
        </div>
      </div>
      <div className="flex flex-col" style={pos({ left: 24, right: 24, top: 392 })}>
        {rest.map((c, i) => (
          <div
            key={c.slug + c.platform}
            className="wr-slide flex items-center gap-3 border-t-[1.5px] border-white/30 py-3"
            style={{ animationDelay: `${0.9 + i * 0.12}s` }}
          >
            <span className="wr-x w-12 text-[46px] opacity-45">{i + 2}</span>
            <span className="min-w-0 flex-1 truncate text-[19px] font-bold">{c.name}</span>
            <span className="wr-mono text-right text-xs leading-snug font-bold">
              {age(c)}
              <br />
              <span style={{ color: c.platform === "kick" ? edition.accents.lime : "#ffb3e1" }}>{platformLabel(c).toUpperCase()}</span>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function Subs({ stats, edition }: SlideProps) {
  const [top, ...rest] = stats.subs;
  const { bg, ink } = edition.slides.subs;
  const dots = Math.max(24, Math.ceil(top!.subMonths / 12) * 12);
  return (
    <>
      <Header label={t("SUBS")} />
      <div className="wr-pop" style={pos({ right: -70, top: 120, width: 250, height: 250, animationDelay: ".4s" })}>
        <div className="wr-spin box-border size-full rounded-full" style={{ border: `26px dashed ${ink}` }} />
      </div>
      <div className="wr-x text-[50px]" style={pos({ left: 24, right: 24, top: 84 })}>
        <Words text={t("Longest\nsub")} />
      </div>
      <div className="flex items-end gap-2.5" style={pos({ left: 18, top: 196 })}>
        <Count n={top!.subMonths} delay={0.5} style={{ fontSize: 240, fontVariationSettings: "'wdth' 70" }} />
        <div className="wr-fade pb-[22px]" style={{ animationDelay: "1s" }}>
          <div className="wr-x text-[40px]">{t("months subbed")}</div>
          <div className="mt-1.5 max-w-[150px] truncate text-lg font-bold">{t("at {name}", { name: top!.name })}</div>
        </div>
      </div>
      <div
        className="grid gap-[7px]"
        style={pos({ left: 24, right: 24, top: 440, gridTemplateColumns: "repeat(12,minmax(0,1fr))" })}
        role="img"
        aria-label={t("{n} months subscribed", { n: top!.subMonths })}
      >
        {Array.from({ length: Math.min(dots, 36) }, (_, i) => (
          <div
            key={i}
            className="wr-pop box-border aspect-square rounded-full"
            style={{
              animationDelay: `${1 + i * 0.03}s`,
              ...(i < top!.subMonths ? { background: ink } : { border: `2px solid ${ink}`, opacity: 0.45 }),
            }}
          />
        ))}
      </div>
      <div className="flex flex-col gap-2" style={pos({ left: 24, right: 24, bottom: 40 })}>
        {rest.slice(0, 2).map((c, i) => (
          <div
            key={c.slug}
            className="wr-slide flex items-center justify-between rounded-full px-[18px] py-3.5"
            style={{ background: ink, color: bg, animationDelay: `${1.6 + i * 0.12}s` }}
          >
            <span className="truncate font-bold">{c.name}</span>
            <span className="wr-x text-2xl">{t("{n} mo.", { n: c.subMonths })}</span>
          </div>
        ))}
        <div className="wr-mono wr-fade mt-1 text-[10px] font-bold tracking-[.12em]" style={{ animationDelay: "1.9s" }}>
          {t("SUBS FROM KICK ONLY FOR NOW")}
        </div>
      </div>
    </>
  );
}

function Months({ stats, edition }: SlideProps) {
  const max = Math.max(...stats.months);
  const peak = stats.months.indexOf(max);
  const lang = getLanguage();
  const name = (m: number, style: "long" | "short") => new Date(2026, m, 1).toLocaleDateString(lang, { month: style });
  const peakName = name(peak, "long");
  const ink = edition.slides.months.ink;
  return (
    <>
      <Header label={t("NEW FOLLOWS")} />
      <div className="wr-x text-[56px]" style={pos({ left: 24, right: 24, top: 84 })}>
        <Words text={t("{month} was\nyour month", { month: peakName })} />
      </div>
      <div className="wr-fade text-[17px] font-medium" style={pos({ left: 24, top: 212, animationDelay: ".6s" })}>
        {t("{n} new channels in a single month.", { n: max })}
      </div>
      <div className="flex items-end gap-1.5" style={pos({ left: 24, right: 24, top: 262, height: 300 })}>
        {stats.months.map((n, i) => (
          <div key={i} className="flex flex-1 flex-col items-center gap-1.5">
            <span className="wr-mono wr-fade font-bold" style={{ fontSize: i === peak ? 16 : 11, animationDelay: `${1 + i * 0.06}s` }}>
              {n}
            </span>
            <div
              className="wr-gy w-full rounded-full"
              style={{
                height: Math.max(10, Math.round((n / max) * 250)),
                background: i === peak ? edition.accents.pink : n ? ink : `${ink}33`,
                animationDelay: `${0.6 + i * 0.06}s`,
              }}
            />
          </div>
        ))}
      </div>
      <div className="flex gap-1.5" style={pos({ left: 24, right: 24, top: 572 })}>
        {stats.months.map((_, i) => (
          <span key={i} className="wr-mono flex-1 text-center text-[8px] font-bold uppercase">
            {name(i, "short").replace(".", "")}
          </span>
        ))}
      </div>
      <div
        className="wr-mono wr-fade flex justify-between text-xs font-bold tracking-[.06em]"
        style={pos({ left: 24, right: 24, bottom: 40, animationDelay: "1.8s" })}
      >
        <span>{t("TOTAL {n}", { n: stats.newThisYear })}</span>
      </div>
    </>
  );
}

function EmoteTile({ name, url, size, bg }: { name: string; url: string | null; size: number; bg: string }) {
  const [failed, setFailed] = useState(false);
  return url && !failed ? (
    <img
      src={url}
      alt={name}
      draggable={false}
      style={{ width: size * 0.78, height: size * 0.78 }}
      className="object-contain"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="wr-x" style={{ fontSize: size * 0.7, color: bg === "#141414" ? "#fff" : "#141414" }}>
      {name[0]}
    </span>
  );
}

function Emotes({ stats, edition }: SlideProps) {
  const [top, ...rest] = stats.emotes;
  const a = edition.accents;
  const colors = [a.pink, a.yellow, a.orange, a.teal];
  return (
    <>
      <Header label={t("EMOTES")} />
      <div className="wr-x text-[56px]" style={pos({ left: 24, right: 24, top: 84 })}>
        <Words text={t("Your chat\nlanguage")} />
      </div>
      <div className="flex items-center gap-[18px]" style={pos({ left: 24, right: 24, top: 236 })}>
        <div
          className="wr-drop flex size-[150px] flex-none items-center justify-center rounded-[34px] shadow-[0_18px_0_-6px_rgba(0,0,0,.25)]"
          style={{ background: a.lime, animationDelay: ".4s" }}
        >
          <EmoteTile name={top!.name} url={top!.url} size={150} bg={a.lime} />
        </div>
        <div className="wr-fade min-w-0" style={{ animationDelay: "1.2s" }}>
          <div className="wr-x text-xl" style={{ color: a.lime }}>
            #1
          </div>
          <div className="wr-x mt-1 truncate text-[44px]" style={{ fontVariationSettings: "'wdth' 62", textTransform: "none" }}>
            {top!.name}
          </div>
          <div className="wr-mono mt-2 text-xs font-bold">{t("{n}× SENT", { n: top!.uses })}</div>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-3" style={pos({ left: 24, right: 24, top: 430 })}>
        {rest.slice(0, 4).map((e, i) => (
          <div key={e.name} className="flex min-w-0 flex-col items-center gap-2">
            <div
              className="wr-drop flex aspect-square w-full items-center justify-center rounded-[20px] shadow-[0_10px_0_-4px_rgba(0,0,0,.25)]"
              style={{ background: colors[i], animationDelay: `${0.75 + i * 0.12}s` }}
            >
              <EmoteTile name={e.name} url={e.url} size={76} bg={colors[i]!} />
            </div>
            <span className="max-w-full truncate text-[13px] font-bold">{e.name}</span>
            <span className="wr-mono -mt-1.5 text-[11px]">{e.uses}×</span>
          </div>
        ))}
      </div>
      <div
        className="wr-mono wr-fade text-[10px] font-bold tracking-[.12em]"
        style={pos({ left: 24, right: 24, bottom: 40, animationDelay: "2s" })}
      >
        {t("COUNTED FROM EMOTES SENT FROM SIDEKICK")}
      </div>
    </>
  );
}

function Type({ stats, edition }: SlideProps) {
  const { bg, ink } = edition.slides.type;
  const names = Object.values(TYPES).map((x) => t(x.name).toUpperCase());
  const me = TYPES[stats.type];
  const kickPct = stats.total ? Math.round((stats.kick / stats.total) * 100) : 0;
  const chips = [
    t("Ø {n} YEARS", { n: stats.avgYears.toLocaleString(getLanguage(), { maximumFractionDigits: 1 }) }),
    t("{n} SUBS", { n: stats.subs.length }),
    `${kickPct} % KICK`,
  ];
  return (
    <>
      <div className="wr-dim flex flex-col gap-1.5" style={pos({ left: 0, right: 0, top: 40 })}>
        {Array.from({ length: 7 }, (_, i) => {
          const seq =
            names
              .slice(i % names.length)
              .concat(names.slice(0, i % names.length))
              .join(" · ") + " · ";
          return (
            <div key={i} className="overflow-hidden whitespace-nowrap">
              <span
                className="wr-x wr-mq text-[76px]"
                style={{
                  fontVariationSettings: "'wdth' 70",
                  color: i % 2 ? "transparent" : ink,
                  WebkitTextStroke: `2px ${ink}`,
                  animationDuration: `${26 + i * 3}s`,
                  animationDirection: i % 2 ? "reverse" : "normal",
                }}
              >
                {seq + seq}
              </span>
            </div>
          );
        })}
      </div>
      <Header label={t("COLLECTOR TYPE")} />
      <div
        className="wr-pop rounded-[28px] px-6 pt-[26px] pb-6"
        style={pos({ left: 24, right: 24, top: 190, background: ink, color: bg, animationDelay: "1.9s" })}
      >
        <div className="wr-mono text-[10px] font-bold tracking-[.16em]">{t("YOU ARE")}</div>
        <div className="wr-x mt-2 text-[60px] text-[#f4f4f0]">{t(me.name)}</div>
        <div className="mt-3.5 text-[15px] leading-relaxed text-white/80">{t(me.text)}</div>
        <div className="mt-[18px] flex flex-wrap gap-2">
          {chips.map((c) => (
            <span key={c} className="wr-mono rounded-full px-[11px] py-[7px] text-[11px] font-bold" style={{ background: bg, color: ink }}>
              {c}
            </span>
          ))}
        </div>
      </div>
      <div className="wr-pop z-[3]" style={pos({ right: 30, top: 160, width: 70, height: 70, animationDelay: "2.3s" })}>
        <div className="wr-spark wr-spin size-full" style={{ background: edition.accents.yellow }} />
      </div>
    </>
  );
}

function Summary({ data, edition, now }: { data: WrapData; edition: Edition; now: Date }) {
  const [filter, setFilter] = useState<WrapFilter>("all");
  const [bump, setBump] = useState(0);
  const s = useMemo(() => summarize(data, filter, now), [data, filter, now]);
  const card = edition.card[filter];
  const labels: Record<WrapFilter, string> = { all: t("All"), kick: "Kick", twitch: "Twitch" };
  const top = [...s.oldest.slice(0, 5)];
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  useEffect(() => setSaved("idle"), [filter]);
  const cardRef = useRef<HTMLDivElement>(null);
  const save = async () => {
    if (!cardRef.current) return;
    setSaved("saving");
    try {
      const picture = await captureElement(cardRef.current, 24);
      await saveToSidePicker(picture, `SideKick Wrapped ${now.getFullYear()}${filter === "all" ? "" : " " + labels[filter]}`);
      setSaved("saved");
    } catch {
      setSaved("failed");
    }
  };
  return (
    <>
      <div className="flex gap-2" style={pos({ left: 24, right: 24, top: 30 })} onClick={(e) => e.stopPropagation()}>
        {(Object.keys(labels) as WrapFilter[]).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={filter === k}
            onClick={() => {
              if (filter === k) return;
              setFilter(k);
              setBump((b) => b + 1);
            }}
            className="wr-btn h-[38px] flex-1 rounded-full text-sm font-bold"
            style={
              filter === k
                ? { background: "#f4f4f0", color: "#121212" }
                : { background: "transparent", color: "#f4f4f0", boxShadow: "inset 0 0 0 1.5px rgba(244,244,240,.4)" }
            }
          >
            {labels[k]}
          </button>
        ))}
      </div>
      <div
        ref={cardRef}
        key={bump}
        className={bump ? "wr-bump" : undefined}
        style={pos({
          left: 24,
          right: 24,
          top: 84,
          padding: 16,
          borderRadius: 24,
          background: card.bg,
          color: card.ink,
          transition: "background-color .5s ease, color .5s ease",
          cursor: "default",
        })}
      >
        <div className="relative h-[120px] overflow-hidden rounded-2xl bg-black/10">
          <div className="wr-blob absolute -top-[30px] -left-5 size-[120px] bg-current opacity-90" />
          <div className="wr-burst wr-spin absolute top-[30px] left-24 size-[84px] bg-current opacity-55" />
          <div className="absolute -top-6 left-[172px] size-[70px] rounded-full border-[10px] border-current opacity-35" />
          <div className="wr-x absolute right-3 bottom-1.5 text-[64px]" style={{ fontVariationSettings: "'wdth' 72" }}>
            {now.getFullYear()}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3.5">
          <div className="min-w-0">
            <div className="wr-mono text-[10px] font-bold tracking-[.12em] opacity-75">{t("LONGEST FOLLOWS")}</div>
            {top.map((c, i) => (
              <div key={c.slug + c.platform} className="mt-[7px] flex gap-2 truncate text-sm font-bold">
                <span className="w-3 opacity-60">{i + 1}</span>
                <span className="truncate">{c.name}</span>
              </div>
            ))}
          </div>
          <div className="min-w-0">
            <div className="wr-mono text-[10px] font-bold tracking-[.12em] opacity-75">{t("TOP EMOTES")}</div>
            {s.emotes.map((e, i) => (
              <div key={e.name} className="mt-[7px] flex h-5 items-center gap-2 text-sm font-bold">
                <span className="w-3 shrink-0 opacity-60">{i + 1}</span>
                <span className="grid size-[22px] shrink-0 place-items-center">
                  <EmoteTile name={e.name} url={e.url} size={28} bg={card.bg} />
                </span>
                <span className="truncate">{e.name}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3.5">
          <div>
            <div className="wr-mono text-[10px] font-bold tracking-[.12em] opacity-75">{t("CHANNELS")}</div>
            <div className="wr-x mt-1 text-[52px]">{s.total}</div>
          </div>
          <div>
            <div className="wr-mono text-[10px] font-bold tracking-[.12em] opacity-75">{t("NEW THIS YEAR")}</div>
            <div className="wr-x mt-1 text-[52px]">+{s.newThisYear}</div>
          </div>
        </div>
        <div className="wr-mono mt-3.5 flex justify-between border-t-2 border-current pt-2.5 text-[10px] font-bold tracking-[.12em]">
          <span>{t(TYPES[s.type].name).toUpperCase()}</span>
          <span>SIDEKICK WRAPPED</span>
        </div>
      </div>
      <p
        className="text-center text-[12px] leading-[1.45] text-balance opacity-60"
        style={pos({ left: 32, right: 32, bottom: 88, color: "#f4f4f0" })}
      >
        {t(
          "This Wrapped is built from what was already there: follows, subs and the emotes you sent. SideKick now keeps track of more, so next year's will be a lot richer.",
        )}
      </p>
      <button
        type="button"
        disabled={saved === "saving" || saved === "saved"}
        onClick={(e) => {
          e.stopPropagation();
          void save();
        }}
        className="wr-btn h-[46px] rounded-full text-sm font-bold disabled:cursor-default"
        style={pos({ left: 24, right: 24, bottom: 26, background: "#f4f4f0", color: "#121212" })}
      >
        {saved === "saving"
          ? t("Saving…")
          : saved === "saved"
            ? t("Saved to SidePicker")
            : saved === "failed"
              ? t("Could not save. Try again")
              : t("Save to SidePicker")}
      </button>
    </>
  );
}

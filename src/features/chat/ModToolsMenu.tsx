import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Ban, Eraser, LayoutDashboard, ShieldCheck, Target, Undo2 } from "lucide-react";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { Plus } from "@/components/animate-ui/icons/plus";
import { Settings } from "@/components/animate-ui/icons/settings";
import { X } from "@/components/animate-ui/icons/x";
import { openSettings } from "@/app/ui";
import { Button } from "@/components/Button";
import { Select } from "@/components/Select";
import { cn } from "@/lib/cn";
import { describeError } from "@/kick/errors";
import { listBans } from "@/kick/unofficial/modTools";
import { openPredictionTools, runningPrediction, unresolvedPrediction, useModPanelRequest } from "./modPanel";
import { useModeration } from "./useModeration";
import { t } from "@/i18n";

const PANEL_WIDTH = 300;
const FIELD =
  "h-9 min-w-0 w-full rounded-lg border border-seam bg-ink px-3 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line";

const POLL_LENGTHS = [30, 60, 120, 300, 600, 1_800].map((seconds) => ({ value: seconds, label: lengthLabel(seconds) }));
const RESULT_LENGTHS = [15, 30, 60, 120].map((seconds) => ({ value: seconds, label: lengthLabel(seconds) }));
const PREDICTION_LENGTHS = [60, 120, 300, 600, 1_800].map((seconds) => ({ value: seconds, label: lengthLabel(seconds) }));

function lengthLabel(seconds: number): string {
  return seconds < 60 ? `${seconds} s` : t("{v1} min", { v1: seconds / 60 });
}

type View = "menu" | "poll" | "prediction" | "bans";

/** "ends in 12 min" for a timeout still running, "ended" once it has run out. */
function timeLeft(expiresAt: number, now: number): string {
  const minutes = Math.ceil((expiresAt - now) / 60_000);
  if (minutes <= 0) return "ended";
  if (minutes < 60) return t("ends in {minutes} min", { minutes: minutes });
  if (minutes < 1_440) return t("ends in {v1} h", { v1: Math.ceil(minutes / 60) });
  return t("ends in {v1} d", { v1: Math.ceil(minutes / 1_440) });
}

/** Who is banned or timed out, newest first, with a way to lift each. */
function BansList({ slug, onBack }: { slug: string; onBack(): void }) {
  const moderation = useModeration(slug);
  const bans = useQuery({ queryKey: ["channel-bans", slug], queryFn: () => listBans(slug), staleTime: 15_000 });
  const [filter, setFilter] = useState("");
  const now = Date.now();
  const shown = (bans.data ?? []).filter((b) => b.username.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="flex flex-col gap-2.5">
      <FormHeader title={t("Banned users")} onBack={onBack} />
      <input
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        placeholder={t("Search")}
        aria-label={t("Search banned users")}
        className={FIELD}
      />
      {bans.isPending ? (
        <p className="py-3 text-center text-xs text-fog">{t("Loading…")}</p>
      ) : bans.error ? (
        <p role="alert" className="text-xs text-alert">
          {describeError(bans.error)}
        </p>
      ) : shown.length === 0 ? (
        <p className="py-3 text-center text-xs text-fog">{filter ? t("No one matches.") : t("No one is banned or timed out.")}</p>
      ) : (
        <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
          {shown.map((ban) => (
            <li key={ban.id} className="flex items-center gap-2 rounded-lg bg-ink/60 px-2.5 py-1.5">
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-xs font-semibold text-paper">{ban.username}</span>
                <span className="truncate text-2xs text-fog">
                  {ban.permanent ? t("Banned") : t("Timeout · {v1}", { v1: ban.expiresAt ? timeLeft(ban.expiresAt, now) : "temporary" })}
                  {ban.bannedBy && ` · by ${ban.bannedBy}`}
                  {ban.reason && ` · ${ban.reason}`}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void moderation.unban({ id: ban.id, username: ban.username }, ban.permanent ? "ban" : "timeout")}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-signal-soft px-2 text-2xs font-semibold text-signal transition-colors hover:bg-signal/20"
              >
                <Undo2 className="size-3" />
                {ban.permanent ? t("Unban") : t("Remove timeout")}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The shield in the chat header, for moderators: start a poll or a prediction, clear the chat.
 * Managing a running poll or prediction is on its banner.
 */
export function ModToolsMenu({ slug, onSettings, onDashboard }: { slug: string; onSettings?: () => void; onDashboard?: () => void }) {
  const moderation = useModeration(slug);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  // `/poll` and `/prediction` in the message box open the panel on that form.
  const [initialView, setInitialView] = useState<View>("menu");
  const request = useModPanelRequest();
  // A request left over from before this menu was mounted (another channel's) is not for it.
  const handled = useRef(request.seq);
  useEffect(() => {
    if (request.seq === handled.current) return;
    handled.current = request.seq;
    if (!request.view || !buttonRef.current) return;
    setInitialView(request.view);
    setAnchor(buttonRef.current.getBoundingClientRect());
    // Only a new request acts.
  }, [request.seq]);
  if (!moderation.can) return null;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          setInitialView("menu");
          setAnchor(anchor ? null : (buttonRef.current?.getBoundingClientRect() ?? null));
        }}
        aria-label={t("Moderator tools")}
        aria-expanded={anchor !== null}
        title={t("Moderator tools")}
        className={cn(
          "rounded-md p-1.5 transition-colors hover:bg-hover hover:text-paper",
          anchor ? "bg-signal-soft text-signal" : "text-fog",
        )}
      >
        <ShieldCheck className="size-4" />
      </button>
      {anchor && (
        <Panel
          key={request.seq}
          anchor={anchor}
          slug={slug}
          initialView={initialView}
          onSettings={onSettings}
          onDashboard={onDashboard}
          onClose={() => setAnchor(null)}
        />
      )}
    </>
  );
}

function Panel({
  anchor,
  slug,
  initialView,
  onSettings,
  onDashboard,
  onClose,
}: {
  anchor: DOMRect;
  slug: string;
  initialView: View;
  onSettings?: () => void;
  onDashboard?: () => void;
  onClose(): void;
}) {
  const moderation = useModeration(slug);
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(initialView);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      // The toggle button handles its own clicks, and a Select's list is rendered outside the panel.
      const element = target as HTMLElement;
      if (!ref.current?.contains(target) && !element.closest?.("[aria-label='Moderator tools'], [role='listbox']")) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const left = Math.max(8, Math.min(anchor.right - PANEL_WIDTH, window.innerWidth - PANEL_WIDTH - 8));
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={t("Moderator tools")}
      style={{ left, top: anchor.bottom + 6, width: PANEL_WIDTH, maxHeight: window.innerHeight - anchor.bottom - 14 }}
      className="fixed z-50 overflow-y-auto rounded-2xl border border-seam-strong bg-graphite p-3 shadow-[var(--shadow-pop)] motion-safe:animate-[pop-in_140ms_var(--ease-out-quick)]"
    >
      {view === "menu" && (
        <div className="flex flex-col gap-1">
          <MenuItem icon={<BarChart3 className="size-4" />} label={t("Start a poll")} onClick={() => setView("poll")} />
          <MenuItem
            icon={<Target className="size-4" />}
            label={unresolvedPrediction(slug) ? t("Settle the running prediction") : t("Start a prediction")}
            onClick={async () => {
              // A running prediction comes first: its controls are in the points panel. Kick is asked, not just the chat.
              if (!(await runningPrediction(slug))) return setView("prediction");
              onClose();
              await openPredictionTools(slug);
            }}
          />
          <MenuItem icon={<Ban className="size-4" />} label={t("Banned users")} onClick={() => setView("bans")} />
          {onDashboard && (
            <MenuItem
              icon={<LayoutDashboard className="size-4" />}
              label={t("Moderator dashboard")}
              onClick={() => {
                onClose();
                onDashboard();
              }}
            />
          )}
          <MenuItem
            icon={<Eraser className="size-4" />}
            label={confirmClear ? t("Click again to clear the chat") : t("Clear chat")}
            danger
            onClick={() => {
              if (!confirmClear) return setConfirmClear(true);
              void moderation.clear();
              onClose();
            }}
          />
          <div aria-hidden className="my-1 h-px bg-seam" />
          <MenuItem
            icon={<Settings animateOnHover animateOnTap className="size-4" />}
            label={t("Moderation settings")}
            onClick={() => {
              onClose();
              // A chat with settings of its own (SideChat) shows those, not the main window's.
              if (onSettings) onSettings();
              else openSettings("moderation");
            }}
          />
        </div>
      )}
      {view === "bans" && <BansList slug={slug} onBack={() => setView("menu")} />}
      {view === "poll" && (
        <PollForm
          onBack={() => setView("menu")}
          onSubmit={async (draft) => {
            if (await moderation.startPoll(draft)) onClose();
          }}
        />
      )}
      {view === "prediction" && (
        <PredictionForm
          onBack={() => setView("menu")}
          onSubmit={async (draft) => {
            if (await moderation.startPrediction(draft)) onClose();
          }}
        />
      )}
    </div>,
    document.body,
  );
}

function MenuItem({ icon, label, danger, onClick }: { icon: ReactNode; label: string; danger?: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-left text-[0.8125rem] font-medium transition-colors hover:bg-hover",
        danger ? "text-alert" : "text-paper",
      )}
    >
      {icon}
      {t(label)}
    </button>
  );
}

function FormHeader({ title, onBack }: { title: string; onBack(): void }) {
  return (
    <div className="mb-2.5 flex items-center gap-2">
      <button
        type="button"
        onClick={onBack}
        aria-label={t("Back")}
        className="rounded-md p-1 text-fog transition-colors hover:bg-hover hover:text-paper"
      >
        <ArrowLeft animateOnHover animateOnTap className="size-4" />
      </button>
      <h3 className="text-[0.8125rem] font-semibold text-paper">{t(title)}</h3>
    </div>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-2xs text-fog">
      {t(label)}
      {children}
    </label>
  );
}

function PollForm({
  onBack,
  onSubmit,
}: {
  onBack(): void;
  onSubmit(draft: { title: string; options: string[]; durationSeconds: number; resultSeconds: number }): Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [duration, setDuration] = useState(120);
  const [result, setResult] = useState(15);
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const valid = title.trim().length > 0 && filled.length >= 2;

  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || busy) return;
        setBusy(true);
        await onSubmit({ title, options: filled, durationSeconds: duration, resultSeconds: result });
        setBusy(false);
      }}
    >
      <FormHeader title={t("Start a poll")} onBack={onBack} />
      <Labeled label={t("Question")}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value.slice(0, 100))}
          placeholder={t("What should we play next?")}
          className={FIELD}
          autoFocus
        />
      </Labeled>
      <div className="flex flex-col gap-1.5">
        <span className="text-2xs text-fog">{t("Options (2 to 6)")}</span>
        {options.map((option, i) => (
          <div key={i} className="flex gap-1.5">
            <input
              value={option}
              onChange={(e) => setOptions(options.map((o, j) => (j === i ? e.target.value.slice(0, 50) : o)))}
              placeholder={t("Option {v1}", { v1: i + 1 })}
              aria-label={t("Option {v1}", { v1: i + 1 })}
              className={FIELD}
            />
            {options.length > 2 && (
              <button
                type="button"
                onClick={() => setOptions(options.filter((_, j) => j !== i))}
                aria-label={t("Remove option {v1}", { v1: i + 1 })}
                className="shrink-0 rounded-lg px-2 text-fog transition-colors hover:bg-hover hover:text-alert"
              >
                <X animateOnHover animateOnTap className="size-3.5" />
              </button>
            )}
          </div>
        ))}
        {options.length < 6 && (
          <button
            type="button"
            onClick={() => setOptions([...options, ""])}
            className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-dashed border-seam-strong text-2xs font-medium text-mist transition-colors hover:bg-hover hover:text-paper"
          >
            <Plus animateOnHover animateOnTap className="size-3.5" />
            {t("Add option")}
          </button>
        )}
      </div>
      <div className="flex gap-3 text-xs text-mist">
        <Labeled label={t("Open for")}>
          <Select value={duration} options={POLL_LENGTHS} onChange={setDuration} label={t("Poll length")} />
        </Labeled>
        <Labeled label={t("Show result for")}>
          <Select value={result} options={RESULT_LENGTHS} onChange={setResult} label={t("How long the result stays")} />
        </Labeled>
      </div>
      <Button type="submit" disabled={!valid || busy} className="w-full">
        {busy ? t("Starting…") : t("Start poll")}
      </Button>
    </form>
  );
}

function PredictionForm({
  onBack,
  onSubmit,
}: {
  onBack(): void;
  onSubmit(draft: { title: string; outcomes: [string, string]; durationSeconds: number }): Promise<void>;
}) {
  const [title, setTitle] = useState("");
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [duration, setDuration] = useState(120);
  const [busy, setBusy] = useState(false);
  const valid = title.trim().length > 0 && first.trim().length > 0 && second.trim().length > 0;

  return (
    <form
      className="flex flex-col gap-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid || busy) return;
        setBusy(true);
        await onSubmit({ title, outcomes: [first, second], durationSeconds: duration });
        setBusy(false);
      }}
    >
      <FormHeader title={t("Start a prediction")} onBack={onBack} />
      <Labeled label={t("Question")}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value.slice(0, 100))}
          placeholder={t("Will we win this round?")}
          className={FIELD}
          autoFocus
        />
      </Labeled>
      <Labeled label={t("Outcomes")}>
        <input
          value={first}
          onChange={(e) => setFirst(e.target.value.slice(0, 25))}
          placeholder={t("Outcome 1")}
          aria-label={t("Outcome 1")}
          className={FIELD}
        />
        <input
          value={second}
          onChange={(e) => setSecond(e.target.value.slice(0, 25))}
          placeholder={t("Outcome 2")}
          aria-label={t("Outcome 2")}
          className={cn(FIELD, "mt-1.5")}
        />
      </Labeled>
      <Labeled label={t("Betting open for")}>
        <Select value={duration} options={PREDICTION_LENGTHS} onChange={setDuration} label={t("Betting time")} />
      </Labeled>
      <Button type="submit" disabled={!valid || busy} className="w-full">
        {busy ? t("Starting…") : t("Start prediction")}
      </Button>
    </form>
  );
}

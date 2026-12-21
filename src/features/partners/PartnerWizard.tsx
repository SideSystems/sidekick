/**
 * The SideKick Partner wizard: from "do you stream?" through the application to the music, one step at a time, full screen, on
 * the same frame as the first-run tour. Which steps it shows comes from `stepsFor` and is fixed when it opens, so a step that
 * changes the status (applying, verifying) does not pull the steps from under the streamer.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check as CheckIcon, LoaderCircle } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Button } from "@/components/Button";
import { CopyField } from "@/features/auth/CopyField";
import { signIn, useSession } from "@/features/auth/session";
import { useOnboarding } from "@/features/onboarding/onboarding";
import { SocialIcon } from "@/components/SocialIcon";
import { WizardShell, useWizard, type WizardStep } from "@/features/wizard/WizardShell";
import { getLanyardPresence, getNowPlaying, type LanyardPresence } from "@/kick/thirdParty/lanyard";
import { describeError, toKickError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { openExternal } from "@/lib/open";
import { readPersisted, writePersisted } from "@/lib/persist";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import { usePartnerMe, type PartnerMe } from "./partners";
import { closePartnerWizard, openPartnerWizard, usePartnerWizard } from "./partnerWizardStore";
import { afterDiscordSignIn, shouldCelebrate, stepsFor, type PartnerStepId } from "./wizardSteps";
import {
  ApprovedStage,
  BadgeStage,
  BenefitsStage,
  CodeStage,
  ConfirmStage,
  DiscordSignInStage,
  LanyardStage,
  SignInStage,
  SongStage,
  WaitingStage,
} from "./PartnerStages";

const DISCORD_ID = /^\d{17,20}$/;
const LANYARD_INVITE = "https://discord.gg/lanyard";
const LANYARD_SITE = "https://lanyard.rest";
const SONG_POLL_MS = 5_000;
const CELEBRATED_KEY = "partner-approved-celebrated";
const MUSIC: PartnerStepId[] = ["discord-id", "lanyard", "code", "confirm", "play", "done"];

/** Mounted once in the shell: the wizard when it is open, and the one-time "you were approved" that opens it. */
export function PartnerWizard() {
  const open = usePartnerWizard((s) => s.open);
  useCelebration();
  return open ? <Wizard /> : null;
}

/** Opens the wizard on its celebration once the application is approved: once ever, and not over another dialog. */
function useCelebration(): void {
  const status = usePartnerMe().data?.status;
  const wizardOpen = usePartnerWizard((s) => s.open);
  const tourOpen = useOnboarding((s) => s.open);
  useEffect(() => {
    if (status !== "approved" || wizardOpen || tourOpen) return;
    let cancelled = false;
    void readPersisted(CELEBRATED_KEY, z.literal(true))
      .catch(() => true as const)
      .then((celebrated) => {
        const dialogOpen = document.querySelector('[aria-modal="true"]') !== null;
        if (cancelled || !shouldCelebrate(status, celebrated === true, dialogOpen)) return;
        void writePersisted(CELEBRATED_KEY, true).catch(() => undefined);
        openPartnerWizard("approved");
      });
    return () => {
      cancelled = true;
    };
  }, [status, wizardOpen, tourOpen]);
}

/** Why `partners_discord_verify` refused, from the server's 409 `error`. */
function verifyError(error: unknown): string {
  switch (toKickError(error).detail) {
    case "lanyard_missing":
      return t("Lanyard can't see you yet. Join discord.gg/lanyard with this Discord account.");
    case "code_missing":
      return t("The code is not in your Discord status yet. Set it as your custom status and try again in a few seconds.");
    case "code_expired":
    case "no_code":
      return t("The code expired. Start again for a new one.");
    default:
      return describeError(error);
  }
}

/** Why Sign in with Discord failed, from the server's `error`. */
function discordSignInError(error: unknown): string {
  switch (toKickError(error).detail) {
    case "discord_not_configured":
      return t("Connecting with Discord isn't available yet. Enter your Discord ID instead.");
    case "discord_code_rejected":
      return t("Discord didn't accept the sign-in. Try again.");
    case "discord_unavailable":
      return t("Discord isn't answering. Try again in a moment.");
    default:
      return describeError(error);
  }
}

function Wizard() {
  const { from, preview } = usePartnerWizard();
  const signedIn = useSession((s) => s.phase === "signed_in");
  const me = usePartnerMe();
  // Signed in, the steps wait for the status; signed out there is nothing to wait for. Once they start they stay: signing in on
  // the way refetches the status, and that must not take the wizard down and start it over.
  const [initial, setInitial] = useState<{ me: PartnerMe | null } | null>(null);
  const ready = !signedIn || me.data !== undefined || me.error !== null;
  useEffect(() => {
    if (ready && !initial) setInitial({ me: me.data ?? null });
  }, [ready, initial, me.data]);
  if (!initial) return null;
  return <Steps initial={initial.me} signedIn={signedIn} from={from} preview={preview} />;
}

function Steps({
  initial,
  signedIn,
  from,
  preview,
}: {
  initial: PartnerMe | null;
  signedIn: boolean;
  from: ReturnType<typeof usePartnerWizard.getState>["from"];
  /** A preview of the announcement: only the steps that send nothing to the server. */
  preview: boolean;
}) {
  const client = useQueryClient();
  const [ids, setIds] = useState<PartnerStepId[]>(() =>
    preview ? ["intro", "benefits"] : stepsFor({ status: initial?.status ?? null, signedIn, hasMusic: !!initial?.discordId, from }),
  );
  const [index, setIndex] = useState(0);
  const [discordId, setDiscordId] = useState(initial?.discordId ?? "");
  const [code, setCode] = useState("");
  const [account, setAccount] = useState<{ username: string; avatarUrl: string | null } | null>(null);
  const stepId = ids[index] as PartnerStepId;
  const goTo = (id: PartnerStepId) => setIndex(Math.max(0, ids.indexOf(id)));
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["partner-me"] });
    void client.invalidateQueries({ queryKey: ["partners"] });
  };

  // Polls the song on the steps that show it.
  const listening = (stepId === "play" || stepId === "done") && DISCORD_ID.test(discordId);
  const song = useQuery({
    queryKey: ["now-playing", discordId],
    queryFn: () => getNowPlaying(discordId),
    enabled: listening,
    refetchInterval: listening ? SONG_POLL_MS : false,
    retry: false,
  });

  // Checks Lanyard by itself while its step is open.
  const onLanyard = stepId === "lanyard" && DISCORD_ID.test(discordId);
  const presence = useQuery({
    queryKey: ["lanyard-presence", discordId],
    queryFn: () => getLanyardPresence(discordId),
    enabled: onLanyard,
    refetchInterval: onLanyard ? LANYARD_POLL_MS : false,
    retry: false,
  });

  const steps = useMemo<WizardStep[]>(
    () =>
      ids.map((id) => {
        switch (id) {
          case "intro":
            return {
              id,
              label: t("Hi"),
              eyebrow: t("New in SideKick"),
              title: ["Do you stream ", "on Kick", "?"],
              text: t("SideKick now has partners: streamers who support SideKick, and whom SideKick shows to everyone who uses it."),
              controls: <IntroChoice />,
              stage: <BadgeStage />,
              hideNext: true,
            };
          case "benefits":
            return {
              id,
              label: t("Benefits"),
              eyebrow: t("SideKick Partner"),
              title: ["What partners ", "get", ""],
              text: t("Recommend SideKick to your viewers, and SideKick shows you to all of its users."),
              controls: <BenefitList />,
              stage: <BenefitsStage />,
            };
          case "signin":
            return {
              id,
              label: t("Sign in"),
              eyebrow: t("Your channel"),
              title: ["Sign in with ", "your channel", ""],
              text: t("Use the Kick account of the channel you stream on. SideKick checks with Kick that the channel is yours."),
              controls: <SignInControl />,
              stage: <SignInStage />,
              canNext: signedIn,
            };
          case "apply":
            return {
              id,
              label: t("Apply"),
              eyebrow: t("Application"),
              title: ["Ask to become a ", "partner", ""],
              text:
                initial?.status === "rejected" || initial?.status === "revoked"
                  ? t("Your last application or partnership ended. You can ask again any time.")
                  : t("We look at every application ourselves. You will see the answer right here in SideKick."),
              controls: <ApplyControl onApplied={refresh} />,
              stage: <BadgeStage />,
              hideNext: true,
            };
          case "waiting":
            return {
              id,
              label: t("Waiting"),
              eyebrow: t("Application sent"),
              title: ["Thanks, we'll be in ", "touch", ""],
              text: t(
                "Your application is waiting for approval. Once it is approved, SideKick celebrates with you and helps you connect your music.",
              ),
              stage: <WaitingStage />,
              center: true,
            };
          case "approved":
            return {
              id,
              label: t("Approved"),
              eyebrow: t("Welcome aboard"),
              title: ["You are a SideKick ", "Partner", ""],
              text: t(
                "Your badge is on your stream and your channel is at the top of Home for everyone who uses SideKick. One more thing: your music.",
              ),
              stage: <ApprovedStage />,
            };
          case "discord-id":
            return {
              id,
              label: "Discord",
              eyebrow: t("Your music · 1"),
              title: ["Connect your ", "Discord", ""],
              text: t("SideKick reads what you play on Spotify from your Discord. Connect it with one click, or enter your Discord ID."),
              controls: (
                <DiscordIdControl
                  value={discordId}
                  onChange={setDiscordId}
                  onCode={setCode}
                  clientId={initial?.discordClientId ?? null}
                  onSignedIn={(user) => {
                    setDiscordId(user.id);
                    setAccount(user);
                    refresh();
                    setIds(afterDiscordSignIn);
                  }}
                />
              ),
              stage: <DiscordSignInStage />,
              hideNext: true,
            };
          case "lanyard":
            return {
              id,
              label: "Lanyard",
              eyebrow: t("Your music · 2"),
              title: ["Join ", "Lanyard", ""],
              text: t("Lanyard is a free service that shares your Discord activity. It sees you only while you are on its Discord server."),
              controls: <LanyardControl presence={presence.data} failed={presence.isError} />,
              stage: <LanyardStage />,
              canNext: !!presence.data?.joined,
            };
          case "code":
            return {
              id,
              label: t("Code"),
              eyebrow: t("Your music · 3"),
              title: ["Prove it is ", "you", ""],
              text: t("Set this code as your custom status on Discord, so we know the account is yours. It is valid for 15 minutes."),
              controls: <CodeControl code={code} onVerified={(user) => (setAccount(user), refresh())} />,
              stage: <CodeStage code={code} />,
              hideNext: true,
            };
          case "confirm":
            return {
              id,
              label: t("Confirm"),
              eyebrow: t("Your music · 4"),
              title: ["Is this ", "you", "?"],
              text: t("This is the Discord account the code was on. You can remove the code from your status now."),
              controls: <ConfirmControl onNo={() => (refresh(), goTo("discord-id"))} />,
              stage: account ? <ConfirmStage {...account} /> : null,
              hideNext: true,
            };
          case "play":
            return {
              id,
              label: t("Play"),
              eyebrow: t("Your music · 5"),
              title: ["Play ", "something", ""],
              text: song.data
                ? t("There it is. Viewers see this under your stream.")
                : t("Play a song on Spotify. It shows up here in a few seconds, the same way your viewers will see it."),
              stage: <SongStage song={song.data} />,
              nextLabel: song.data ? undefined : t("Finish later"),
            };
          case "done":
            return {
              id,
              label: t("Done"),
              eyebrow: t("All set"),
              title: ["Your music ", "plays", ""],
              text: t("Whenever you listen to Spotify, your viewers see the song under your stream. Nothing else to do."),
              controls: (
                <Button size="sm" variant="ghost" onClick={() => (setIds(MUSIC), setIndex(0))}>
                  {t("Connect another Discord")}
                </Button>
              ),
              stage: <SongStage song={song.data} />,
            };
        }
      }),
    // The step components read their own state; only what the step text and stage show is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids, signedIn, discordId, code, account, song.data, presence.data, presence.isError, initial?.status],
  );

  // Signing in moves on by itself.
  useEffect(() => {
    if (signedIn && stepId === "signin") setIndex((i) => i + 1);
  }, [signedIn, stepId]);

  return (
    <WizardShell
      steps={steps}
      index={Math.min(index, steps.length - 1)}
      onIndex={setIndex}
      onClose={closePartnerWizard}
      label={t("SideKick Partner")}
      doneLabel={t("Done")}
      skipLabel={t("Close")}
      freeNav={false}
    />
  );
}

function IntroChoice() {
  const { next, finish } = useWizard();
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" onClick={next}>
        {t("Yes, I stream")}
      </Button>
      <Button onClick={finish}>{t("No, I only watch")}</Button>
    </div>
  );
}

const BENEFITS = [
  { title: "SideKick Partner badge", text: "On your stream card and your channel, everywhere in SideKick." },
  { title: "A spot at the top of Home", text: "Live partners come first, above the recommendations, for everyone who uses SideKick." },
  { title: "Your music under your stream", text: "Viewers see the song you play on Spotify, with a spinning record." },
];

function BenefitList() {
  return (
    <ol className="flex flex-col gap-2.5">
      {BENEFITS.map((b, i) => (
        <li
          key={b.title}
          className="flex gap-3 rounded-xl border border-seam bg-raised/50 p-3 motion-safe:animate-[rise-in_460ms_var(--ease-out-quick)_both]"
          style={{ animationDelay: `${200 + i * 90}ms` }}
        >
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-signal text-2xs font-bold text-ink">{i + 1}</span>
          <span className="flex flex-col gap-0.5">
            <span className="text-[0.8125rem] font-medium text-paper">{t(b.title)}</span>
            <span className="text-2xs leading-snug text-fog">{t(b.text)}</span>
          </span>
        </li>
      ))}
      <li
        className="flex items-center gap-3 px-3 text-2xs text-mist motion-safe:animate-[rise-in_460ms_var(--ease-out-quick)_both]"
        style={{ animationDelay: `${200 + BENEFITS.length * 90}ms` }}
      >
        <span className="grid size-6 shrink-0 place-items-center rounded-full border border-dashed border-signal-line text-signal">+</span>
        {t("More benefits will come over time.")}
      </li>
    </ol>
  );
}

function SignInControl() {
  const phase = useSession((s) => s.phase);
  return (
    <Button variant="primary" disabled={phase === "signing_in"} onClick={() => void signIn()}>
      {phase === "signing_in" ? t("Signing in…") : t("Sign in with Kick")}
    </Button>
  );
}

function ApplyControl({ onApplied }: { onApplied(): void }) {
  const { next } = useWizard();
  const apply = useMutation({
    mutationFn: () => call("partners_apply"),
    onSuccess: () => {
      onApplied();
      next();
    },
  });
  return (
    <div className="flex flex-col gap-2">
      <Button variant="primary" className="self-start" disabled={apply.isPending} onClick={() => apply.mutate()}>
        {apply.isPending ? t("Sending…") : t("Apply for partnership")}
      </Button>
      {apply.error && <p className="text-[0.8125rem] text-live">{describeError(apply.error)}</p>}
    </div>
  );
}

const LANYARD_POLL_MS = 3000;

/**
 * The three things Lanyard needs, each with what Lanyard sees right now (checked every few seconds): its server, the server
 * allowed to see your activity, and Spotify shown in Discord. Only the first is needed to go on; the song step proves the rest.
 */
function LanyardControl({ presence, failed }: { presence: LanyardPresence | undefined; failed: boolean }) {
  const joined = !!presence?.joined;
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      <Check
        state={joined ? "done" : "now"}
        title={joined ? t("You're on the Lanyard server") : t("Join the Lanyard server")}
        hint={t("With the same Discord account.")}
      >
        {!joined && (
          <span className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void openExternal(LANYARD_INVITE)}
              className="flex h-9 items-center gap-2 rounded-lg bg-[#5865f2] px-3.5 text-[0.8125rem] font-semibold text-white transition-[background-color,scale] duration-150 ease-out-quick hover:bg-[#4752c4] active:scale-[0.98]"
            >
              <SocialIcon platform="discord" className="size-4" />
              {t("Open the invite")}
            </button>
            <button
              type="button"
              onClick={() => void openExternal(LANYARD_SITE)}
              className="text-xs text-fog underline-offset-2 transition-colors hover:text-paper hover:underline"
            >
              lanyard.rest
            </button>
          </span>
        )}
      </Check>
      <Check
        state={presence?.visible ? "done" : joined ? "now" : "later"}
        title={t("Let the server see your activity")}
        hint={t("Server menu (its name, top left) → Privacy Settings → Activity Status on.")}
      />
      <Check
        state={presence?.spotify ? "done" : joined ? "now" : "later"}
        title={t("Show Spotify in your status")}
        hint={t("Settings → Connections → Spotify → Display Spotify as your status. Play a song to check it.")}
      />
      <p className="mt-1 flex items-center gap-2 text-2xs text-fog">
        {failed ? (
          t("Lanyard isn't answering. Still trying…")
        ) : (
          <>
            <span className="size-1.5 rounded-full bg-signal motion-safe:animate-pulse" />
            {t("Checking by itself every few seconds.")}
          </>
        )}
      </p>
    </div>
  );
}

/** One line of the Lanyard checklist: done (a tick), the one to do now (lit), or one for later (dim). */
function Check({ state, title, hint, children }: { state: "done" | "now" | "later"; title: string; hint: string; children?: ReactNode }) {
  return (
    <div
      className={cn(
        "flex gap-3 rounded-xl p-3 transition-[background-color,opacity] duration-300",
        state === "now" ? "bg-white/[0.04]" : "bg-transparent",
        state === "later" && "opacity-50",
      )}
    >
      <span
        className={cn(
          "grid size-6 shrink-0 place-items-center rounded-full transition-colors duration-300",
          state === "done" ? "bg-[#23a55a] text-white" : "bg-white/[0.06] text-fog",
        )}
      >
        {state === "done" ? (
          <CheckIcon className="size-3.5 motion-safe:animate-[pop-in_300ms_var(--ease-out-quick)]" strokeWidth={3} />
        ) : state === "now" ? (
          <LoaderCircle className="size-3.5 motion-safe:animate-spin" />
        ) : (
          <span className="size-1.5 rounded-full bg-fog" />
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className={cn("text-[0.8125rem] font-semibold", state === "done" ? "text-mist" : "text-paper")}>{title}</span>
        {state !== "done" && <span className="text-2xs leading-snug text-fog">{hint}</span>}
        {children && <span className="mt-1.5">{children}</span>}
      </span>
    </div>
  );
}

/** How long Sign in with Discord shows only a spinner before it offers to start over. */
const SIGN_IN_RETRY_MS = 10_000;

interface DiscordAccount {
  id: string;
  username: string;
  avatarUrl: string | null;
}

/** Sign in with Discord first (no Developer Mode needed), the Discord ID by hand under it. */
function DiscordIdControl({
  value,
  onChange,
  onCode,
  clientId,
  onSignedIn,
}: {
  value: string;
  onChange(id: string): void;
  onCode(code: string): void;
  clientId: string | null;
  onSignedIn(user: DiscordAccount): void;
}) {
  const { next } = useWizard();
  const valid = DISCORD_ID.test(value);
  const signIn = useMutation({
    mutationFn: () => call<DiscordAccount>("partners_discord_oauth", { clientId }),
    onSuccess: (user) => {
      onSignedIn(user);
      next();
    },
  });
  const start = useMutation({
    mutationFn: () => call<{ code: string }>("partners_discord_start", { discordId: value }),
    onSuccess: ({ code }) => {
      onCode(code);
      next();
    },
  });
  // A spinner while the browser is out; only if nothing comes back for a while can the button start over.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!signIn.isPending) return;
    const timer = setTimeout(() => setSlow(true), SIGN_IN_RETRY_MS);
    return () => clearTimeout(timer);
  }, [signIn.isPending, signIn.submittedAt]);
  const waiting = signIn.isPending && !slow;
  // Signing in with Discord is the way; typing the ID (it needs Developer Mode) waits behind a link.
  const [manual, setManual] = useState(!clientId || value !== "");
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      {clientId && (
        <>
          <button
            type="button"
            onClick={() => signIn.mutate()}
            disabled={waiting}
            aria-busy={waiting}
            className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-[#5865f2] text-[0.9375rem] font-semibold text-white transition-[background-color,scale] duration-150 ease-out-quick hover:bg-[#4752c4] disabled:cursor-wait disabled:hover:bg-[#5865f2] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5865f2] active:scale-[0.98]"
          >
            {waiting ? <LoaderCircle className="size-5 animate-spin" /> : <SocialIcon platform="discord" className="size-5" />}
            {/* Clicked again after a while, it starts over: the Rust side cancels the attempt still waiting. */}
            {waiting ? t("Waiting for Discord…") : signIn.isPending ? t("Try again") : t("Connect with Discord")}
          </button>
          {signIn.isPending && (
            <p className="text-center text-2xs text-fog">{t("Finish signing in in your browser, then come back here.")}</p>
          )}
          {signIn.error && <p className="text-center text-[0.8125rem] text-live">{discordSignInError(signIn.error)}</p>}
        </>
      )}
      {!manual ? (
        <button
          type="button"
          onClick={() => setManual(true)}
          className="mt-5 self-center text-xs text-fog underline-offset-2 transition-colors hover:text-paper hover:underline"
        >
          {t("Can't sign in? Enter your Discord ID instead")}
        </button>
      ) : (
        <div className={cn("flex flex-col gap-2", clientId && "mt-5")}>
          <p className="text-2xs text-fog">
            {t("In Discord turn on Settings → Advanced → Developer Mode, then right-click yourself → Copy User ID.")}
          </p>
          <div className="flex gap-2">
            <input
              value={value}
              onChange={(e) => onChange(e.target.value.trim())}
              onKeyDown={(e) => e.key === "Enter" && valid && start.mutate()}
              inputMode="numeric"
              placeholder="123456789012345678"
              aria-label={t("Discord ID")}
              autoFocus={!!clientId}
              className={cn(
                "h-10 min-w-0 flex-1 rounded-lg bg-ink px-3 font-mono text-sm text-paper ring-1 outline-none transition-shadow",
                value === "" || valid ? "ring-white/[0.08] focus:ring-signal" : "ring-live/60",
              )}
            />
            <Button
              variant={clientId ? "secondary" : "primary"}
              className="h-10"
              disabled={!valid || start.isPending}
              onClick={() => start.mutate()}
            >
              {t("Continue")}
            </Button>
          </div>
          {value !== "" && !valid && <p className="text-2xs text-live">{t("A Discord ID is 17 to 20 digits.")}</p>}
          {start.error && <p className="text-[0.8125rem] text-live">{describeError(start.error)}</p>}
        </div>
      )}
    </div>
  );
}

function CodeControl({ code, onVerified }: { code: string; onVerified(user: { username: string; avatarUrl: string | null }): void }) {
  const { next } = useWizard();
  const verify = useMutation({
    mutationFn: () => call<{ username: string; avatarUrl: string | null }>("partners_discord_verify"),
    onSuccess: (user) => {
      onVerified(user);
      next();
    },
  });
  return (
    <div className="flex flex-col gap-3">
      <CopyField value={code} label={t("Code")} />
      <Button variant="primary" className="self-start" disabled={verify.isPending} onClick={() => verify.mutate()}>
        {verify.isPending ? t("Checking…") : t("Verify")}
      </Button>
      {verify.error && (
        <p key={verify.failureCount} className="text-[0.8125rem] text-live motion-safe:animate-[rise-in_300ms_var(--ease-out-quick)_both]">
          {verifyError(verify.error)}
        </p>
      )}
    </div>
  );
}

function ConfirmControl({ onNo }: { onNo(): void }) {
  const { next } = useWizard();
  const remove = useMutation({ mutationFn: () => call("partners_discord_remove"), onSuccess: onNo });
  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <Button variant="primary" onClick={next}>
          {t("Yes, it's me")}
        </Button>
        <Button disabled={remove.isPending} onClick={() => remove.mutate()}>
          {t("No, it isn't")}
        </Button>
      </div>
      {remove.error && <p className="text-[0.8125rem] text-live">{describeError(remove.error)}</p>}
    </div>
  );
}

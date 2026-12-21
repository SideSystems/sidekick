import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/Button";
import { KickMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import { cancelSignIn, signIn, useSession } from "@/features/auth/session";
import { cancelTwitchSignIn, startTwitchSignIn, useTwitchSession } from "@/platforms/twitch/session";
import { t } from "@/i18n";

/** One platform's account: its mark, what signing in brings, and the button (or who is signed in). */
function Row({ mark, name, hint, status }: { mark: ReactNode; name: string; hint: string; status: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-black ring-1 ring-white/[0.06]">{mark}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[0.8125rem] font-semibold text-paper">{name}</span>
        <span className="text-2xs leading-snug text-fog">{hint}</span>
      </span>
      <span className="shrink-0">{status}</span>
    </div>
  );
}

function SignedIn({ as }: { as: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-signal">
      <Check className="size-3.5" />
      {as}
    </span>
  );
}

export function KickAccountRow() {
  const phase = useSession((s) => s.phase);
  const user = useSession((s) => s.user);
  return (
    <Row
      mark={<KickMark className="h-4 w-auto fill-[#53FC18]" />}
      name="Kick"
      hint={t("Your follows, chat, subs, drops and Kicks")}
      status={
        phase === "signed_in" && user ? (
          <SignedIn as={user.name} />
        ) : phase === "signing_in" ? (
          <Button size="sm" onClick={cancelSignIn}>
            {t("Cancel")}
          </Button>
        ) : (
          <Button size="sm" variant="primary" onClick={() => void signIn()}>
            {t("Sign in")}
          </Button>
        )
      }
    />
  );
}

export function TwitchAccountRow() {
  const session = useTwitchSession();
  return (
    <Row
      mark={<SocialIcon platform="twitch" className="size-[18px] text-[#a970ff]" />}
      name="Twitch"
      hint={
        session.phase === "pending"
          ? t("Confirm code {code} on the Twitch page that opened", { code: session.userCode })
          : t("Your Twitch follows and writing in Twitch chat")
      }
      status={
        session.phase === "signed-in" ? (
          <SignedIn as={session.login} />
        ) : session.phase === "pending" ? (
          <Button size="sm" onClick={cancelTwitchSignIn}>
            {t("Cancel")}
          </Button>
        ) : (
          <Button size="sm" onClick={() => void startTwitchSignIn()} className="bg-[#9146FF] text-white hover:bg-[#a970ff]">
            {t("Sign in")}
          </Button>
        )
      }
    />
  );
}

/** Kick and Twitch sign-in, side by side: the onboarding's accounts step. */
export function PlatformAccounts() {
  return (
    <div className="flex flex-col gap-3.5 rounded-xl bg-raised/50 p-4 ring-1 ring-white/[0.05]">
      <KickAccountRow />
      <div className="h-px bg-seam" />
      <TwitchAccountRow />
    </div>
  );
}

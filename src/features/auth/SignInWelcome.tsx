import { useEffect, useMemo, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/Button";
import { hideSignInWelcome, useSignInWelcome } from "./welcomeStore";
import { t } from "@/i18n";

const AUTO_CLOSE_MS = 6_000;
const CONFETTI_COUNT = 30;
const COLORS = ["#53fc18", "#74ff42", "#3fbf12", "#eef1ef", "#b4bab6"];

/** A burst of small pieces thrown outwards from the check mark. Positions are random once per popup. */
function useConfetti(seed: number) {
  return useMemo(
    () =>
      Array.from({ length: CONFETTI_COUNT }, (_, i) => {
        const angle = (i / CONFETTI_COUNT) * Math.PI * 2 + Math.random() * 0.5;
        const distance = 110 + Math.random() * 120;
        return {
          x: Math.cos(angle) * distance,
          y: Math.sin(angle) * distance * 0.85 + 30,
          r: (Math.random() - 0.5) * 540,
          size: 5 + Math.random() * 6,
          color: COLORS[i % COLORS.length],
          round: i % 3 === 0,
          delay: 0.7 + Math.random() * 0.12,
          duration: 0.9 + Math.random() * 0.7,
        };
      }),
    // A new burst for every popup, not for every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [seed],
  );
}

/** "You're all set": a short celebration after signing in. Closes by itself, on a click or on Escape. */
export function SignInWelcome() {
  const name = useSignInWelcome((s) => s.name);
  const shownAt = useSignInWelcome((s) => s.shownAt);
  const confetti = useConfetti(shownAt);

  useEffect(() => {
    if (!name) return;
    const timer = setTimeout(hideSignInWelcome, AUTO_CLOSE_MS);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter") hideSignInWelcome();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [name, shownAt]);

  if (!name) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("You are all set")}
      onClick={hideSignInWelcome}
      className="fixed inset-0 z-[200] flex items-center justify-center bg-ink/70 backdrop-blur-sm"
      style={{ animation: "welcome-backdrop 300ms var(--ease-out-quick) both" }}
    >
      <div
        onClick={(event) => event.stopPropagation()}
        className="relative flex w-[360px] max-w-[90vw] flex-col items-center overflow-hidden rounded-2xl bg-graphite px-8 pt-10 pb-8 text-center ring-1 ring-white/[0.07]"
        style={{ animation: "welcome-card 650ms cubic-bezier(0.22, 1, 0.36, 1) both", boxShadow: "0 30px 80px -20px rgba(83,252,24,0.25)" }}
      >
        <div
          aria-hidden
          className="pointer-events-none absolute top-0 left-1/2 size-72 -translate-x-1/2 -translate-y-1/3 rounded-full"
          style={{
            background: "radial-gradient(closest-side, rgba(83,252,24,0.22), transparent)",
            animation: "welcome-glow 4s ease-in-out infinite",
          }}
        />

        <div className="relative size-24">
          <svg viewBox="0 0 96 96" className="size-full overflow-visible" aria-hidden>
            <circle
              cx="48"
              cy="48"
              r="44"
              fill="rgba(83,252,24,0.08)"
              stroke="#53fc18"
              strokeWidth="2.5"
              strokeDasharray="277"
              strokeDashoffset="277"
              style={{ animation: "welcome-draw 800ms cubic-bezier(0.22, 1, 0.36, 1) 150ms forwards" }}
            />
            <path
              d="M30 50l13 13 24-28"
              fill="none"
              stroke="#53fc18"
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="60"
              strokeDashoffset="60"
              style={{ animation: "welcome-draw 500ms cubic-bezier(0.22, 1, 0.36, 1) 600ms forwards" }}
            />
          </svg>
          {confetti.map((piece, index) => (
            <span
              key={index}
              aria-hidden
              className="absolute top-1/2 left-1/2 block"
              style={
                {
                  width: piece.size,
                  height: piece.size,
                  marginLeft: -piece.size / 2,
                  marginTop: -piece.size / 2,
                  background: piece.color,
                  borderRadius: piece.round ? "50%" : "2px",
                  opacity: 0,
                  "--x": `${piece.x}px`,
                  "--y": `${piece.y}px`,
                  "--r": `${piece.r}deg`,
                  animation: `welcome-confetti ${piece.duration}s cubic-bezier(0.16, 1, 0.3, 1) ${piece.delay}s both`,
                } as CSSProperties
              }
            />
          ))}
        </div>

        <h2
          className="relative mt-6 text-2xl font-semibold tracking-[-0.02em] text-paper"
          style={{ animation: "welcome-rise 600ms var(--ease-out-quick) 650ms both" }}
        >
          {t("You're all set")}
        </h2>
        <p
          className="relative mt-2 text-[0.8125rem] leading-relaxed text-mist"
          style={{ animation: "welcome-rise 600ms var(--ease-out-quick) 760ms both" }}
        >
          {t("Welcome,")} <span className="font-semibold text-paper">{name}</span>.
          <br />
          {t("Thanks for using SideKick.")}
        </p>
        <div className="relative mt-6" style={{ animation: "welcome-rise 600ms var(--ease-out-quick) 880ms both" }}>
          <Button variant="primary" onClick={hideSignInWelcome} className="px-6">
            {t("Let's go")}
          </Button>
        </div>

        <span
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-signal/70"
          style={{ animation: `welcome-countdown ${AUTO_CLOSE_MS}ms linear both` }}
        />
      </div>
    </div>,
    document.body,
  );
}

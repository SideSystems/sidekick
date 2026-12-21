import { Globe } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Small flags for the languages the app offers (FEATURED_LANGUAGES), drawn here: Windows shows flag emoji as two letters. Simplified
 * where the real one has fine detail (the Slovak coat of arms, the Union Jack's offset stripes). Any other code shows a globe.
 */
const FLAGS: Record<string, ReactNode> = {
  cs: (
    <>
      <rect width="30" height="10" fill="#fff" />
      <rect y="10" width="30" height="10" fill="#d7141a" />
      <path d="M0 0 15 10 0 20Z" fill="#11457e" />
    </>
  ),
  sk: (
    <>
      <rect width="30" height="7" fill="#fff" />
      <rect y="7" width="30" height="6" fill="#0b4ea2" />
      <rect y="13" width="30" height="7" fill="#ee1c25" />
      <path d="M6 4.5h7v6.5c0 2.6-1.8 4.2-3.5 5-1.7-.8-3.5-2.4-3.5-5Z" fill="#ee1c25" stroke="#fff" strokeWidth=".8" />
      <path d="M9.5 6.5v7M7.8 8.6h3.4M8.3 10.6h2.4" stroke="#fff" strokeWidth=".9" />
    </>
  ),
  en: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#fff" strokeWidth="4" />
      <path d="M0 0 30 20M30 0 0 20" stroke="#c8102e" strokeWidth="1.5" />
      <path d="M15 0v20M0 10h30" stroke="#fff" strokeWidth="6" />
      <path d="M15 0v20M0 10h30" stroke="#c8102e" strokeWidth="3.4" />
    </>
  ),
  de: (
    <>
      <rect width="30" height="7" fill="#000" />
      <rect y="7" width="30" height="6" fill="#dd0000" />
      <rect y="13" width="30" height="7" fill="#ffce00" />
    </>
  ),
  pl: (
    <>
      <rect width="30" height="10" fill="#fff" />
      <rect y="10" width="30" height="10" fill="#dc143c" />
    </>
  ),
  es: (
    <>
      <rect width="30" height="20" fill="#aa151b" />
      <rect y="5" width="30" height="10" fill="#f1bf00" />
    </>
  ),
  pt: (
    <>
      <rect width="30" height="20" fill="#da291c" />
      <rect width="12" height="20" fill="#046a38" />
      <circle cx="12" cy="10" r="3.6" fill="#ffe900" stroke="#da291c" strokeWidth=".6" />
    </>
  ),
  fr: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="10" height="20" fill="#002395" />
      <rect x="20" width="10" height="20" fill="#ed2939" />
    </>
  ),
};

export function LanguageFlag({ code, className }: { code: string | null; className?: string }) {
  const flag = code ? FLAGS[code] : undefined;
  if (!flag) return <Globe aria-hidden className={cn("size-3.5 shrink-0 text-fog", className)} />;
  return (
    <svg
      aria-hidden
      viewBox="0 0 30 20"
      className={cn("h-3 w-[18px] shrink-0 overflow-hidden rounded-[2px] ring-1 ring-white/15", className)}
    >
      {flag}
    </svg>
  );
}

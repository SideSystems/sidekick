import type { ReactNode } from "react";
import { getLanguage } from "@/i18n";
import { parseNotes } from "./whatsNew";

/** `**bold**` and `` `code` `` inside a line; anything else stays as written. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) => {
    if (/^\*\*.+\*\*$/.test(part)) {
      return (
        <strong key={i} className="font-semibold text-paper">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (/^`.+`$/.test(part)) {
      return (
        <code key={i} className="rounded bg-raised px-1 py-px font-mono text-[0.9em] text-paper">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

/** One release's notes in the app's language: the headline (after `version`, if given), then headings, text and lists as written. */
export function ReleaseNotes({ notes, version }: { notes: string; version?: string }) {
  const { headline, blocks } = parseNotes(notes, getLanguage());
  return (
    <div className="flex flex-col gap-2 text-[0.8125rem] leading-relaxed text-mist">
      <p className="text-sm leading-snug font-semibold text-paper">
        {version && <span className="mr-2 font-mono text-xs text-signal">{version}</span>}
        {inline(headline)}
      </p>
      {blocks.map((block, i) => {
        if (block.kind === "list") {
          return (
            <ul key={i} className="flex flex-col gap-1.5">
              {block.items.map((item, j) => (
                <li key={j} className="flex gap-2.5 leading-snug">
                  <span aria-hidden className="mt-[7px] size-1 shrink-0 rounded-full bg-signal" />
                  <span className="min-w-0 break-words">{inline(item)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.kind === "section") {
          return (
            <h3 key={i} className="mt-3 border-b border-seam pb-1.5 text-[0.9375rem] font-semibold tracking-tight text-paper">
              {inline(block.text)}
            </h3>
          );
        }
        if (block.kind === "subsection") {
          return (
            <h4 key={i} className="mt-1.5 text-[0.8125rem] font-semibold text-signal">
              {inline(block.text)}
            </h4>
          );
        }
        return <p key={i}>{inline(block.text)}</p>;
      })}
    </div>
  );
}

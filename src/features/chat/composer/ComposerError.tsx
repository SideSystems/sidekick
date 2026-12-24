import { CircleAlert } from "lucide-react";

/** Above the box, not under it: it floats over the chat instead of pushing the layout. Give it a key, so a new error plays the entry again. */
export function ComposerError({ message }: { message: string | null }) {
  return (
    <div
      role="alert"
      className="pointer-events-none absolute inset-x-0 bottom-full z-20 mb-2 motion-safe:animate-[error-rise_220ms_var(--ease-out-quick)]"
    >
      <p className="flex items-start gap-2 rounded-lg border border-alert/30 bg-graphite px-3 py-2 text-xs leading-snug text-alert shadow-[var(--shadow-pop)]">
        <CircleAlert className="mt-px size-3.5 shrink-0" />
        <span className="min-w-0">{message}</span>
      </p>
    </div>
  );
}

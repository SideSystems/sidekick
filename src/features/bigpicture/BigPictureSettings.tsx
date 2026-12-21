import type { RefObject } from "react";
import { createPortal } from "react-dom";
import { X } from "@/components/animate-ui/icons/x";
import { KEY_BASE, KEY_NEUTRAL } from "@/components/buttonStyles";
import { cn } from "@/lib/cn";
import { closeSettings, openSettings } from "@/app/ui";
import type { SettingsPage } from "@/features/settings/settingsTab";
import { t } from "@/i18n";

/**
 * Settings in Big Picture: the whole screen instead of a window over it. The pages are a column of big rows on the left, the open page
 * is one long column of cards on the right. Left and Right swap between the two, Up and Down move within, Esc closes.
 * The controls inside the cards are the regular ones; the stylesheet makes them larger under [data-settings].
 */
export function BigPictureSettings({
  pages,
  pinned,
  page,
  bodyRef,
}: {
  pages: readonly SettingsPage[];
  /** Pages kept apart at the bottom of the column (updates, about). */
  pinned: readonly SettingsPage[];
  page: SettingsPage;
  bodyRef: RefObject<HTMLDivElement | null>;
}) {
  const anyHeadings = page.groups.some((g) => !g.bare);
  return createPortal(
    <div
      role="dialog"
      aria-modal
      aria-label={t("Settings")}
      data-settings
      className="fixed inset-0 z-50 flex bg-ink/95 backdrop-blur-2xl motion-safe:animate-[fade-in_180ms_var(--ease-out-quick)]"
    >
      <nav
        aria-label={t("Settings sections")}
        className="flex w-[22rem] shrink-0 flex-col gap-1 overflow-y-auto px-8 py-8 [scrollbar-width:none]"
      >
        <h1 className="px-3 pb-5 font-display text-4xl font-bold tracking-[-0.03em] text-paper">{t("Settings")}</h1>
        {pages.map((p) => (
          <RailItem key={p.id} page={p} current={page.id} />
        ))}
        <div className="mt-auto flex flex-col gap-1 pt-6">
          {pinned.map((p) => (
            <RailItem key={p.id} page={p} current={page.id} />
          ))}
        </div>
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="flex items-start justify-between gap-6 px-12 pt-9 pb-5 max-w-5xl">
          <div className="min-w-0">
            <h2 className="font-display text-3xl font-bold tracking-[-0.025em] text-paper">{t(page.label)}</h2>
            <p className="mt-1 text-base text-fog">{t(page.description)}</p>
          </div>
          <button
            type="button"
            onClick={closeSettings}
            aria-label={t("Close settings")}
            title={t("Close (Esc)")}
            className={cn("flex size-12 shrink-0 items-center justify-center rounded-xl text-mist hover:text-paper", KEY_BASE, KEY_NEUTRAL)}
          >
            <X className="size-5" />
          </button>
        </header>
        <div
          ref={bodyRef}
          key={page.id}
          className={cn(
            "flex min-h-0 w-full max-w-5xl flex-1 flex-col overflow-y-auto px-12 pt-3 pb-24 [mask-image:linear-gradient(to_bottom,transparent,black_1.25rem)] [scrollbar-width:none] motion-safe:animate-[fade-in_150ms_ease-out]",
            anyHeadings ? "gap-12" : "gap-6",
          )}
        >
          {page.groups.map((group) => (
            <div key={group.id} id={`settings-group-${group.id}`} className="flex flex-col gap-5">
              {!group.bare && (
                <div className="flex flex-col gap-1">
                  <h3 className="font-display text-2xl font-semibold tracking-[-0.02em] text-paper">{t(group.label)}</h3>
                  {group.description && <p className="text-base text-fog">{t(group.description)}</p>}
                </div>
              )}
              {group.render()}
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function RailItem({ page, current }: { page: SettingsPage; current: string }) {
  const Icon = page.icon;
  const isCurrent = page.id === current;
  return (
    <button
      type="button"
      onClick={() => !isCurrent && openSettings(page.id)}
      aria-current={isCurrent ? "page" : undefined}
      data-bp-land={isCurrent ? "" : undefined}
      className={cn(
        "flex h-14 items-center gap-4 rounded-2xl px-4 text-left text-xl font-medium",
        isCurrent ? "bg-signal-soft text-signal" : "text-mist hover:bg-hover hover:text-paper",
      )}
    >
      <Icon className="size-6 shrink-0" />
      {t(page.label)}
    </button>
  );
}

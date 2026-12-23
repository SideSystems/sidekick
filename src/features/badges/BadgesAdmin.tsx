import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { KickMark } from "@/components/PlatformMark";
import { SocialIcon } from "@/components/SocialIcon";
import { Section } from "@/features/settings/controls";
import { useSession } from "@/features/auth/session";
import { getChannelByName } from "@/kick/official/channels";
import { getUsers } from "@/kick/official/users";
import { searchKick, type SearchChannel } from "@/kick/unofficial/search";
import { getTwitchUsers } from "@/platforms/twitch/live";
import { twitchLoginFrom } from "@/platforms/twitch/channel";
import { describeError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { cn } from "@/lib/cn";
import { t } from "@/i18n";
import {
  setSideKickBadges,
  sideKickBadgeLook,
  useSideKickBadgesStore,
  type SideKickBadgeEntry,
  type SideKickBadgePlatform,
  type SideKickStaffRole,
} from "./sidekickBadges";
import { SideKickBadgeSvg, sideKickBadgeTitle } from "./SideKickChatBadges";

interface ResolvedUser {
  platform: SideKickBadgePlatform;
  userId: string;
  username: string;
  avatarUrl: string | null;
}

const ROLES: Array<{ id: SideKickStaffRole; label: string }> = [
  { id: "dev", label: "SideKick Dev" },
  { id: "staff", label: "SideKick Staff" },
  { id: "cm", label: "SideKick Community Manager" },
];

const BADGES_PAGE_SIZE = 8;

const entryKey = (entry: Pick<SideKickBadgeEntry, "platform" | "userId" | "role">) => `${entry.platform}:${entry.userId}:${entry.role}`;

/** Admin-only panel under Settings → SideKick Partner: search Kick/Twitch accounts and assign or revoke SideKick chat badges. */
export function BadgesAdmin() {
  const client = useQueryClient();
  const me = useSession((s) => (s.phase === "signed_in" ? s.user : null));
  const entries = useSideKickBadgesStore((s) => s.entries);

  const [platform, setPlatform] = useState<SideKickBadgePlatform>("kick");
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<SearchChannel[]>([]);
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [picked, setPicked] = useState<ResolvedUser | null>(null);
  const [role, setRole] = useState<SideKickStaffRole>("staff");
  const [customLabel, setCustomLabel] = useState("");
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editRole, setEditRole] = useState<SideKickStaffRole>("staff");
  const [editLabel, setEditLabel] = useState("");
  const [page, setPage] = useState(0);

  // Live Kick autocomplete while typing a username (skipped for pure numeric IDs or Twitch).
  useEffect(() => {
    const trimmed = query.trim();
    if (platform !== "kick" || trimmed.length < 2 || /^\d+$/.test(trimmed) || picked) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void searchKick(trimmed)
        .then((res) => !cancelled && setSuggestions(res.channels.slice(0, 5)))
        .catch(() => !cancelled && setSuggestions([]));
    }, 240);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, platform, picked]);

  const resolveAccount = async (raw: string, targetPlatform = platform) => {
    const trimmed = raw.trim().replace(/^@/, "");
    if (!trimmed) return;
    setLookingUp(true);
    setLookupError(null);
    setSuggestions([]);
    try {
      if (targetPlatform === "kick") {
        if (/^\d+$/.test(trimmed)) {
          const [user] = await getUsers([Number(trimmed)]);
          if (!user) throw new Error(t("Kick account not found."));
          setPicked({ platform: "kick", userId: String(user.id), username: user.name, avatarUrl: user.avatarUrl });
          return;
        }
        const channel = await getChannelByName(trimmed);
        if (!channel) throw new Error(t("Kick channel not found."));
        const [user] = await getUsers([channel.userId]).catch(() => []);
        setPicked({
          platform: "kick",
          userId: String(channel.userId),
          username: user?.name ?? channel.slug,
          avatarUrl: user?.avatarUrl ?? null,
        });
      } else {
        const login = twitchLoginFrom(trimmed);
        if (!login) throw new Error(t("Invalid Twitch username."));
        const { identities } = await getTwitchUsers([login]);
        const identity = identities[0];
        if (!identity || !identity.userId) throw new Error(t("Twitch account not found."));
        setPicked({
          platform: "twitch",
          userId: String(identity.userId),
          username: identity.name,
          avatarUrl: identity.avatarUrl,
        });
      }
    } catch (err) {
      setLookupError(err instanceof Error && !("kind" in err) ? err.message : describeError(err));
    } finally {
      setLookingUp(false);
    }
  };

  const grant = useMutation({
    mutationFn: (payload: {
      platform: SideKickBadgePlatform;
      userId: string;
      username: string;
      role: SideKickStaffRole;
      label: string | null;
    }) =>
      call<SideKickBadgeEntry | null>("badges_admin_grant", {
        platform: payload.platform,
        userId: payload.userId,
        username: payload.username,
        role: payload.role,
        label: payload.label,
      }),
    onSuccess: (saved, vars) => {
      const nextEntry: SideKickBadgeEntry = saved ?? {
        platform: vars.platform,
        userId: vars.userId,
        username: vars.username,
        role: vars.role,
        label: vars.label,
        hidden: false,
      };
      const current = useSideKickBadgesStore.getState().entries;
      const filtered = current.filter(
        (e) => !(e.platform === nextEntry.platform && e.userId === nextEntry.userId && e.role === nextEntry.role),
      );
      setSideKickBadges([...filtered, nextEntry]);
      setPicked(null);
      setQuery("");
      setCustomLabel("");
      void client.invalidateQueries({ queryKey: ["sidekick-badges"] });
    },
  });

  const update = useMutation({
    mutationFn: async (payload: { previous: SideKickBadgeEntry; role: SideKickStaffRole; label: string | null }) => {
      const saved = await call<SideKickBadgeEntry | null>("badges_admin_grant", {
        platform: payload.previous.platform,
        userId: payload.previous.userId,
        username: payload.previous.username,
        role: payload.role,
        label: payload.label,
      });
      if (payload.role !== payload.previous.role) {
        await call<void>("badges_admin_revoke", {
          platform: payload.previous.platform,
          userId: payload.previous.userId,
          role: payload.previous.role,
        });
      }
      return saved;
    },
    onSuccess: (saved, vars) => {
      const nextEntry: SideKickBadgeEntry = saved ?? {
        platform: vars.previous.platform,
        userId: vars.previous.userId,
        username: vars.previous.username,
        role: vars.role,
        label: vars.label,
        hidden: vars.previous.hidden,
      };
      const current = useSideKickBadgesStore.getState().entries;
      const filtered = current.filter(
        (e) =>
          !(
            e.platform === vars.previous.platform &&
            e.userId === vars.previous.userId &&
            (e.role === vars.previous.role || e.role === nextEntry.role)
          ),
      );
      setSideKickBadges([...filtered, nextEntry]);
      setEditingKey(null);
      void client.invalidateQueries({ queryKey: ["sidekick-badges"] });
    },
  });

  const revoke = useMutation({
    mutationFn: (entry: SideKickBadgeEntry) =>
      call<void>("badges_admin_revoke", {
        platform: entry.platform,
        userId: entry.userId,
        role: entry.role,
      }),
    onSuccess: (_data, entry) => {
      const current = useSideKickBadgesStore.getState().entries;
      setSideKickBadges(current.filter((e) => !(e.platform === entry.platform && e.userId === entry.userId && e.role === entry.role)));
      if (editingKey === entryKey(entry)) setEditingKey(null);
      void client.invalidateQueries({ queryKey: ["sidekick-badges"] });
    },
  });

  const meHasDev = me !== null && entries.some((e) => e.platform === "kick" && e.userId === String(me.id) && e.role === "dev");
  const busy = grant.isPending || update.isPending || revoke.isPending;
  const totalPages = Math.max(1, Math.ceil(entries.length / BADGES_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const shownEntries = entries.slice(safePage * BADGES_PAGE_SIZE, (safePage + 1) * BADGES_PAGE_SIZE);

  return (
    <Section title={entries.length ? `${t("SideKick badges admin")} · ${entries.length}` : t("SideKick badges admin")}>
      <p className="text-2xs leading-relaxed text-fog">
        {t(
          "Search a Kick or Twitch account to grant or remove SideKick Dev, Staff and Community Manager chat badges. Approved partners get their Partner badge automatically.",
        )}
      </p>

      {me && !meHasDev && (
        <div className="flex items-center justify-between gap-3 rounded-lg bg-signal/[0.08] px-3 py-2 ring-1 ring-signal-line/40">
          <span className="flex items-center gap-2 text-xs text-paper">
            <span className="inline-block size-4">
              <SideKickBadgeSvg role="dev" className="block size-full" />
            </span>
            {t("Add yourself ({name}) as SideKick Dev", { name: me.name })}
          </span>
          <Button
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={() =>
              grant.mutate({
                platform: "kick",
                userId: String(me.id),
                username: me.name,
                role: "dev",
                label: null,
              })
            }
          >
            {t("Add myself")}
          </Button>
        </div>
      )}

      {/* Account lookup */}
      <div className="flex flex-col gap-2.5 rounded-xl bg-white/[0.025] p-3 ring-1 ring-white/[0.06]">
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-ink p-0.5 ring-1 ring-white/[0.07]">
            <button
              type="button"
              onClick={() => {
                setPlatform("kick");
                setPicked(null);
                setLookupError(null);
              }}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                platform === "kick" ? "bg-[#53FC18]/18 text-[#53FC18]" : "text-fog hover:text-paper",
              )}
            >
              <KickMark className="h-2.5 w-auto fill-current" />
              Kick
            </button>
            <button
              type="button"
              onClick={() => {
                setPlatform("twitch");
                setPicked(null);
                setSuggestions([]);
                setLookupError(null);
              }}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-semibold transition-colors",
                platform === "twitch" ? "bg-[#9146FF]/22 text-[#c49bff]" : "text-fog hover:text-paper",
              )}
            >
              <SocialIcon platform="twitch" className="size-3" />
              Twitch
            </button>
          </div>

          <form
            className="flex min-w-0 flex-1 gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void resolveAccount(query);
            }}
          >
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fog" />
              <input
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  if (picked) setPicked(null);
                  setLookupError(null);
                }}
                placeholder={platform === "kick" ? t("Kick username or ID (e.g. NightOwl)") : t("Twitch username")}
                className="h-8 w-full rounded-lg border border-seam bg-ink pr-2.5 pl-8 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
              />
            </div>
            <Button size="sm" type="submit" disabled={lookingUp || !query.trim()}>
              {lookingUp ? t("Searching…") : t("Find")}
            </Button>
          </form>
        </div>

        {/* Live Kick search suggestions */}
        {suggestions.length > 0 && !picked && (
          <ul className="flex flex-col gap-0.5 rounded-lg bg-ink/80 p-1 ring-1 ring-white/[0.06]">
            {suggestions.map((ch) => (
              <li key={ch.slug}>
                <button
                  type="button"
                  onClick={() => {
                    setQuery(ch.username);
                    void resolveAccount(ch.slug, "kick");
                  }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-hover"
                >
                  <Avatar src={ch.avatarUrl} name={ch.username} size={24} live={ch.live} />
                  <span className="truncate font-semibold text-paper">{ch.username}</span>
                  <span className="text-2xs text-fog">/{ch.slug}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {lookupError && <p className="text-xs text-alert">{lookupError}</p>}

        {/* Picked user + role assignment */}
        {picked && (
          <div className="flex flex-col gap-2.5 rounded-lg bg-ink/70 p-2.5 ring-1 ring-signal-line/35">
            <div className="flex items-center gap-2.5">
              <Avatar src={picked.avatarUrl} name={picked.username} size={32} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-paper">
                  {picked.username}
                  {picked.platform === "twitch" ? (
                    <SocialIcon platform="twitch" className="size-3 text-[#b983ff]" />
                  ) : (
                    <KickMark className="h-2.5 w-auto fill-[#53FC18]" />
                  )}
                </div>
                <div className="font-mono text-2xs text-fog">ID: {picked.userId}</div>
              </div>
              <button
                type="button"
                onClick={() => setPicked(null)}
                aria-label={t("Clear")}
                className="rounded-md p-1 text-fog hover:bg-hover hover:text-paper"
              >
                <X className="size-3.5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {ROLES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => setRole(r.id)}
                  aria-pressed={role === r.id}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ring-1 transition-colors",
                    role === r.id ? "bg-raised text-paper ring-signal-line" : "text-mist ring-white/10 hover:bg-hover",
                  )}
                >
                  <span className="inline-block size-4">
                    <SideKickBadgeSvg role={r.id} className="block size-full" />
                  </span>
                  {t(r.label)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                maxLength={48}
                placeholder={t("Optional custom title (e.g. Community Manager, Support…)")}
                className="h-8 min-w-0 flex-1 rounded-lg border border-seam bg-graphite px-2.5 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
              />
              <Button
                size="sm"
                variant="primary"
                disabled={busy}
                onClick={() =>
                  grant.mutate({
                    platform: picked.platform,
                    userId: picked.userId,
                    username: picked.username,
                    role,
                    label: customLabel.trim() || null,
                  })
                }
              >
                {grant.isPending ? t("Saving…") : t("Grant badge")}
              </Button>
            </div>
          </div>
        )}
      </div>

      {grant.error && <p className="text-xs text-alert">{describeError(grant.error)}</p>}
      {update.error && <p className="text-xs text-alert">{describeError(update.error)}</p>}
      {revoke.error && <p className="text-xs text-alert">{describeError(revoke.error)}</p>}

      {/* Existing badges list */}
      {entries.length === 0 ? (
        <p className="text-xs text-fog">{t("No SideKick staff badges assigned yet.")}</p>
      ) : (
        <>
          <ul className="flex flex-col gap-1.5">
            {shownEntries.map((entry) => {
              const key = entryKey(entry);
              const isEditing = editingKey === key;
              const title = sideKickBadgeTitle({ role: entry.role, customLabel: entry.label ?? null });
              return (
                <li
                  key={key}
                  className={cn(
                    "flex flex-col gap-2.5 rounded-lg bg-white/[0.025] px-3 py-2 text-[0.8125rem]",
                    isEditing && "ring-1 ring-signal-line/35",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span className="inline-block size-5 shrink-0" title={title}>
                      <SideKickBadgeSvg
                        role={sideKickBadgeLook(
                          isEditing ? { role: editRole, customLabel: editLabel } : { role: entry.role, customLabel: entry.label },
                        )}
                        className="block size-full"
                      />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-paper">{entry.username || `#${entry.userId}`}</span>
                        {entry.platform === "twitch" ? (
                          <SocialIcon platform="twitch" className="size-3 shrink-0 text-[#b983ff]" />
                        ) : (
                          <KickMark className="h-2.5 w-auto shrink-0 fill-[#53FC18]" />
                        )}
                        {entry.hidden && (
                          <span className="rounded bg-white/[0.07] px-1.5 py-px text-[0.625rem] text-fog">{t("Hidden by user")}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-2xs text-fog">
                        <span>{title}</span>
                        <span className="font-mono opacity-75">ID: {entry.userId}</span>
                      </div>
                    </div>
                    {!isEditing && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={busy}
                          onClick={() => {
                            setEditingKey(key);
                            setEditRole(entry.role);
                            setEditLabel(entry.label ?? "");
                          }}
                        >
                          {t("Edit")}
                        </Button>
                        <RevokeBadgeButton disabled={busy} onConfirm={() => revoke.mutate(entry)} />
                      </div>
                    )}
                  </div>

                  {isEditing && (
                    <form
                      className="flex flex-col gap-2 border-t border-white/[0.06] pt-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        update.mutate({
                          previous: entry,
                          role: editRole,
                          label: editLabel.trim() || null,
                        });
                      }}
                    >
                      <div className="flex flex-wrap gap-1.5">
                        {ROLES.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() => setEditRole(r.id)}
                            aria-pressed={editRole === r.id}
                            className={cn(
                              "inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium ring-1 transition-colors",
                              editRole === r.id ? "bg-raised text-paper ring-signal-line" : "text-mist ring-white/10 hover:bg-hover",
                            )}
                          >
                            <span className="inline-block size-3.5">
                              <SideKickBadgeSvg role={r.id} className="block size-full" />
                            </span>
                            {t(r.label)}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={editLabel}
                          onChange={(e) => setEditLabel(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Escape") setEditingKey(null);
                          }}
                          maxLength={48}
                          placeholder={t("Optional custom title (e.g. Community Manager, Support…)")}
                          autoFocus
                          className="h-8 min-w-0 flex-1 rounded-lg border border-seam bg-ink px-2.5 text-xs text-paper outline-none placeholder:text-fog focus:border-signal-line"
                        />
                        <Button size="sm" variant="secondary" type="button" disabled={busy} onClick={() => setEditingKey(null)}>
                          {t("Cancel")}
                        </Button>
                        <Button size="sm" variant="primary" type="submit" disabled={busy}>
                          {update.isPending ? t("Saving…") : t("Save")}
                        </Button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
          {totalPages > 1 && (
            <div className="flex items-center justify-between gap-2 pt-1 text-xs text-fog">
              <span className="tabular">
                {t("{from}–{to} of {total}", {
                  from: safePage * BADGES_PAGE_SIZE + 1,
                  to: Math.min(entries.length, (safePage + 1) * BADGES_PAGE_SIZE),
                  total: entries.length,
                })}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage === 0}
                  onClick={() => setPage(safePage - 1)}
                  aria-label={t("Previous page")}
                  title={t("Previous page")}
                  className="inline-flex size-7 items-center justify-center rounded-md bg-white/[0.04] text-mist transition-colors hover:bg-hover hover:text-paper disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <span className="min-w-[3.25rem] text-center font-medium text-paper tabular">
                  {safePage + 1} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setPage(safePage + 1)}
                  aria-label={t("Next page")}
                  title={t("Next page")}
                  className="inline-flex size-7 items-center justify-center rounded-md bg-white/[0.04] text-mist transition-colors hover:bg-hover hover:text-paper disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function RevokeBadgeButton({ disabled, onConfirm }: { disabled: boolean; onConfirm(): void }) {
  const [armed, setArmed] = useState(false);
  return (
    <Button
      size="sm"
      variant={armed ? "primary" : "secondary"}
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={() => (armed ? onConfirm() : setArmed(true))}
    >
      {armed ? t("Really remove?") : t("Remove")}
    </Button>
  );
}

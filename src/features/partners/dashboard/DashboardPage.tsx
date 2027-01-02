/** The Streamer Dashboard: a partner, or somebody they let in, lays out the blocks on the partner's channel. */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Redirect, useLocation } from "wouter";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { Notice } from "@/components/Notice";
import { Segmented } from "@/components/PageKit";
import { Select } from "@/components/Select";
import { Switch } from "@/components/Switch";
import { describeError, toKickError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { formatAgo } from "@/lib/format";
import { t } from "@/i18n";
import type { BlockContext } from "../layout/blocks/parts";
import { blerpNameOf, blockProblem } from "../layout/links";
import { useOwnPictures } from "../layout/pictures";
import { layoutQuery, setChannelLayout } from "../layout/useChannelLayout";
import { setPartnerSwitchesLocal, useEditableChannels, usePartnerMe, type EditableChannel } from "../partners";
import { AppearancePanel, type LookTab } from "./AppearancePanel";
import { BlockDnd } from "./BlockDnd";
import { BlockPalette } from "./BlockPalette";
import { Canvas } from "./Canvas";
import { ChannelPreview } from "./ChannelPreview";
import { flushDraft, isDirty, useDraft, type DashboardAnswer, type PublishResult } from "./draft";
import { offerDashboardTip } from "./DashboardTip";
import { EditorsDialog } from "./EditorsDialog";
import { Inspector } from "./Inspector";
import { usable, useMedia } from "./media";
import { say, useNotice } from "./notice";

export function DashboardPage({ slug }: { slug?: string }) {
  const me = usePartnerMe();
  const channels = useEditableChannels();
  // Nobody knows now whether the user is a partner, so they are not sent away.
  if (me.error && !me.data) return <NotOpened error={me.error} onRetry={() => void me.refetch()} />;
  if (!channels) return null;
  const channel = channels.find((c) => c.slug.toLowerCase() === slug?.toLowerCase()) ?? channels[0];
  if (!channel) return <Redirect to="/partners" replace />;
  return <ChannelDashboard key={channel.kickUserId} channel={channel} channels={channels} />;
}

function NotOpened({ error, onRetry }: { error: unknown; onRetry(): void }) {
  return (
    <Notice
      tone="error"
      title="The dashboard could not be opened."
      action={
        <Button size="sm" onClick={onRetry}>
          {t("Try again")}
        </Button>
      }
    >
      {toKickError(error).kind === "network" ? t("SideKick's server didn't answer. Try again in a moment.") : describeError(error)}
    </Notice>
  );
}

function ChannelDashboard({ channel, channels }: { channel: EditableChannel; channels: EditableChannel[] }) {
  const { kickUserId } = channel;
  const answer = useQuery({
    queryKey: ["partner-dashboard", kickUserId],
    queryFn: () => call<DashboardAnswer>("partners_dashboard", { kickUserId }),
    // Every visit starts from what is published now. In between, the answer to a publish says what changed.
    gcTime: 0,
    staleTime: Infinity,
    refetchOnReconnect: false,
    retry: 1,
  });
  const ready = useDraft((s) => s.partnerId === kickUserId);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (answer.data)
      void useDraft
        .getState()
        .open(kickUserId, answer.data)
        .then(() => setOpened(true));
  }, [answer.data, kickUserId]);
  useEffect(() => {
    // The app may be closed right after a change.
    const save = () => void flushDraft();
    window.addEventListener("pagehide", save);
    return () => {
      window.removeEventListener("pagehide", save);
      save();
    };
  }, []);
  if (answer.error) return <NotOpened error={answer.error} onRetry={() => void answer.refetch()} />;
  if (!answer.data || !ready || !opened) return null;
  return (
    <Editor channel={{ ...channel, name: answer.data.name, avatarUrl: answer.data.avatarUrl }} channels={channels} server={answer.data} />
  );
}

function Editor({ channel, channels, server }: { channel: EditableChannel; channels: EditableChannel[]; server: DashboardAnswer }) {
  const client = useQueryClient();
  const [, navigate] = useLocation();
  const [width, setWidth] = useState<"wide" | "narrow">("wide");
  const [shown, setShown] = useState<"edit" | "look" | "preview">("edit");
  const [live, setLive] = useState<"live" | "offline">("live");
  const [lookTab, setLookTab] = useState<LookTab>("theme");
  const [background, setBackground] = useState(true);
  const [editors, setEditors] = useState(server.editors);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(false);
  const { base, by, conflict, outdated, content } = useDraft();
  const dirty = useDraft(isDirty);
  const narrow = width === "narrow";
  const blerpName = blerpNameOf(content.blerpName) ?? null;
  const ctx: BlockContext = useMemo(() => ({ slug: channel.slug, live: false, blerpName, interactive: false }), [channel.slug, blerpName]);

  const media = useMedia((s) => s.items);
  useOwnPictures(
    [...usable(media)],
    media.filter((m) => m.status === "pending").map((m) => m.id),
  );
  // One that was removed leaves the blocks too, or the server would refuse them.
  useEffect(() => useDraft.getState().keepPictures(usable(media)), [media]);

  useEffect(() => void offerDashboardTip(), []);

  const run = async (action: () => Promise<PublishResult>, done: string) => {
    setBusy(true);
    const result = await action().catch((): PublishResult => "error");
    setBusy(false);
    setEnded(result === "no_access");
    if (result === "too_big") say(t("There is too much text in the blocks. Shorten some of it."));
    if (result === "refused") say(t("SideKick's server refused a block. Check its texts and addresses."));
    if (result === "no_picture") say(t("An admin turned down a picture you use. Open the dashboard again and choose another."));
    if (result === "error") say(t("It did not work. Your changes are kept, try again."));
    if (result !== "ok") return;
    const { partnerId, published } = useDraft.getState();
    if (partnerId !== channel.kickUserId) {
      // Another channel was opened meanwhile, and `published` is that one's.
      void client.invalidateQueries({ queryKey: layoutQuery(channel.kickUserId).queryKey });
      return say(done);
    }
    void setChannelLayout(client, channel.kickUserId, published.layout);
    setPartnerSwitchesLocal(channel.kickUserId, {
      spotifyHidden: published.spotifyHidden,
      blerpHidden: published.blerpHidden,
      blerpName: blerpNameOf(published.blerpName) ?? null,
    });
    say(done);
  };
  const publish = () => {
    const unfinished = content.layout.blocks.find(blockProblem);
    if (unfinished) {
      setShown("edit");
      useDraft.getState().select(unfinished.id);
      return say(t("Finish the block first: {problem}", { problem: t(blockProblem(unfinished)!) }));
    }
    if (blerpNameOf(content.blerpName) === undefined) return say(t("This is not a Blerp page"));
    void run(() => useDraft.getState().publish(), t("Published. Viewers see it within a few minutes."));
  };

  const selected = useDraft((s) => s.content.layout.blocks.some((b) => b.id === s.selected));
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1 pt-1">
        <div className="min-w-52 flex-1">
          <h1 className="font-display text-xl leading-tight font-semibold tracking-[-0.02em] text-paper">{t("Streamer Dashboard")}</h1>
          <Status dirty={dirty} at={base} by={by} />
        </div>
        {channels.length > 1 && (
          <Select
            value={channel.slug}
            label={t("Channel")}
            onChange={(slug) => navigate(`/dashboard/${slug}`)}
            options={channels.map((c) => ({ value: c.slug, label: c.name }))}
            className="w-44"
          />
        )}
        <Segmented<"edit" | "look" | "preview">
          value={shown}
          onChange={setShown}
          label={t("Streamer Dashboard")}
          options={[
            { value: "edit", label: t("Blocks") },
            { value: "look", label: t("Appearance") },
            { value: "preview", label: t("Preview") },
          ]}
        />
        {shown === "edit" ? (
          <Segmented<"wide" | "narrow">
            value={width}
            onChange={setWidth}
            label={t("Width of the preview")}
            options={[
              { value: "wide", label: t("Wide") },
              { value: "narrow", label: t("Narrow") },
            ]}
          />
        ) : (
          <Segmented<"live" | "offline">
            value={live}
            onChange={setLive}
            label={t("Preview")}
            options={[
              { value: "live", label: t("Stream on") },
              { value: "offline", label: t("Stream off") },
            ]}
          />
        )}
        {shown === "preview" && (content.layout.page || content.layout.chat) && (
          <label className="flex items-center gap-2 text-[0.8125rem] text-mist">
            {t("Background")}
            <Switch checked={background} onChange={setBackground} />
          </label>
        )}
        {editors && <Button onClick={() => setEditing(true)}>{t("Editors")}</Button>}
        <DiscardButton disabled={!dirty || busy || outdated} />
        <Button variant="primary" disabled={!dirty || busy || outdated || conflict !== null} onClick={publish}>
          {t("Publish")}
        </Button>
      </header>

      {outdated && (
        <Bar>{t("This channel has blocks from a newer SideKick. Update SideKick to edit them, or something would be lost.")}</Bar>
      )}
      {ended && <Bar>{t("You can no longer edit this channel. Your changes stay on this computer.")}</Bar>}
      {conflict && (
        <Bar
          actions={
            <>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void run(() => useDraft.getState().resolve("theirs"), t("Their version is loaded."))}
              >
                {t("Load their version")}
              </Button>
              <Button
                size="sm"
                disabled={busy || outdated}
                onClick={() => void run(() => useDraft.getState().resolve("mine"), t("Published. Viewers see it within a few minutes."))}
              >
                {t("Publish mine over it")}
              </Button>
            </>
          }
        >
          {conflict.by && conflict.at
            ? t("{name} published another version {when}.", { name: conflict.by, when: formatAgo(Date.parse(conflict.at), Date.now()) })
            : t("Somebody published another version in the meantime.")}
        </Bar>
      )}

      {shown !== "edit" ? (
        <div inert={outdated && shown === "look"} className="flex min-h-0 flex-1 gap-3">
          <ChannelPreview
            channel={channel}
            ctx={ctx}
            live={live === "live"}
            background={background || shown === "look"}
            chatFirst={shown === "look" && lookTab === "chat"}
          />
          {shown === "look" && <AppearancePanel tab={lookTab} onTab={setLookTab} />}
        </div>
      ) : (
        <BlockDnd ctx={ctx}>
          {/* Without room for both panels, the selected block takes the palette's place. */}
          <div inert={outdated} data-selected={selected || undefined} className="group/dash @container/dash flex min-h-0 flex-1 gap-3">
            <BlockPalette still={narrow} />
            <Canvas ctx={ctx} narrow={narrow}>
              <div className="flex items-center gap-4 px-1 pb-5">
                <Avatar src={channel.avatarUrl} name={channel.name} size={52} />
                <div>
                  <p className="font-display text-xl font-semibold tracking-[-0.02em] text-paper">{channel.name}</p>
                  <p className="text-[0.8125rem] text-fog">{t("The blocks are under the video and this header.")}</p>
                </div>
              </div>
            </Canvas>
            <Inspector ctx={ctx} hasDiscord={server.hasDiscord} />
          </div>
        </BlockDnd>
      )}
      {editing && editors && (
        <EditorsDialog
          owner={channel}
          editors={editors}
          onChange={(change) => setEditors((now) => now && change(now))}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  );
}

function Status({ dirty, at, by }: { dirty: boolean; at: string | null; by: string | null }) {
  const notice = useNotice((s) => s.text);
  const published = at
    ? by
      ? t("Published {when} by {name}", { when: formatAgo(Date.parse(at), Date.now()), name: by })
      : t("Published {when}", { when: formatAgo(Date.parse(at), Date.now()) })
    : t("Nothing is published yet");
  return (
    <p role="status" className="mt-0.5 truncate text-[0.8125rem] text-fog">
      {notice ? <span className="text-paper">{notice}</span> : dirty ? `${t("Unpublished changes")} · ${published}` : published}
    </p>
  );
}

/** Two clicks, because the changes cannot be brought back. */
function DiscardButton({ disabled }: { disabled: boolean }) {
  const [armed, setArmed] = useState(false);
  return (
    <Button
      variant="ghost"
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (armed) useDraft.getState().discard();
        setArmed(!armed);
      }}
    >
      {armed ? t("Really discard?") : t("Discard")}
    </Button>
  );
}

function Bar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-graphite px-4 py-3 text-[0.8125rem] text-paper">
      <span className="min-w-0 flex-1">{children}</span>
      {actions}
    </div>
  );
}

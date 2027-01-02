import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation } from "@tanstack/react-query";
import { Avatar } from "@/components/Avatar";
import { Button } from "@/components/Button";
import { describeError, KickError } from "@/kick/errors";
import { call } from "@/lib/ipc";
import { t } from "@/i18n";
import type { EditableChannel } from "../partners";
import { Field, INPUT, Modal } from "./fields";

const MAX_EDITORS = 5;

function Person({ person, line, children }: { person: Pick<EditableChannel, "name" | "avatarUrl">; line: string; children?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-raised px-3 py-2.5">
      <Avatar src={person.avatarUrl} name={person.name} size={34} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[0.8125rem] font-semibold text-paper">{person.name}</p>
        <p className="truncate text-2xs text-fog">{line}</p>
      </div>
      {children}
    </div>
  );
}

const problemOf = (error: unknown) =>
  error instanceof KickError && error.status === 404 ? t("Nobody on Kick has this name.") : error ? describeError(error) : undefined;

/** Who may edit the channel besides its partner. Only the partner gets here; changes apply at once, without publishing. */
export function EditorsDialog({
  owner,
  editors,
  onChange,
  onClose,
}: {
  owner: EditableChannel;
  editors: EditableChannel[];
  /** Gets what to do with the list as it is by then: an answer can come after the dialog was closed and opened again. */
  onChange(change: (editors: EditableChannel[]) => EditableChannel[]): void;
  onClose(): void;
}) {
  const [name, setName] = useState("");
  const find = useMutation({ mutationFn: (slug: string) => call<EditableChannel>("partners_editor_find", { slug }) });
  const add = useMutation({
    mutationFn: (kickUserId: number) => call<EditableChannel>("partners_editor_add", { kickUserId }),
    onSuccess: (added) => {
      onChange((now) => [...now.filter((e) => e.kickUserId !== added.kickUserId), added]);
      find.reset();
      setName("");
    },
  });
  const remove = useMutation({
    mutationFn: (kickUserId: number) => call("partners_editor_remove", { partnerId: owner.kickUserId, kickUserId }),
    onSuccess: (_, kickUserId) => onChange((now) => now.filter((e) => e.kickUserId !== kickUserId)),
  });
  const slug = name
    .trim()
    .replace(/^(https:\/\/)?(www\.)?kick\.com\//i, "")
    .replace(/^@/, "")
    .toLowerCase();
  const valid = /^[a-z0-9_-]{1,50}$/.test(slug);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    add.reset();
    if (valid) find.mutate(slug);
  };
  const found = find.data;
  const already = found && (found.kickUserId === owner.kickUserId || editors.some((e) => e.kickUserId === found.kickUserId));
  return (
    <Modal title={t("Who can edit")} onClose={onClose}>
      <p className="text-[0.8125rem] leading-relaxed text-mist">
        {t(
          "Your moderator, for example. They can change the blocks and publish them. They cannot add other people, disconnect your Discord or end the partnership.",
        )}
      </p>
      <div className="flex flex-col gap-2 overflow-y-auto [scrollbar-width:thin]">
        <Person person={owner} line={t("You, the partner")} />
        {editors.map((editor) => (
          <Person key={editor.kickUserId} person={editor} line={`kick.com/${editor.slug}`}>
            <Button size="sm" disabled={remove.isPending} onClick={() => remove.mutate(editor.kickUserId)}>
              {t("Remove")}
            </Button>
          </Person>
        ))}
      </div>
      {remove.error && <p className="text-xs text-alert">{describeError(remove.error)}</p>}
      {editors.length < MAX_EDITORS ? (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <Field label={t("Name on Kick")} error={problemOf(find.error)}>
            <span className="flex gap-2">
              <input
                value={name}
                maxLength={80}
                onChange={(e) => {
                  setName(e.target.value);
                  find.reset();
                }}
                className={INPUT}
              />
              <Button type="submit" disabled={!valid || find.isPending}>
                {t("Find")}
              </Button>
            </span>
          </Field>
          {found && (
            <Person person={found} line={`kick.com/${found.slug}`}>
              {already ? (
                <span className="text-2xs text-fog">{t("Can edit already")}</span>
              ) : (
                <Button size="sm" variant="primary" disabled={add.isPending} onClick={() => add.mutate(found.kickUserId)}>
                  {t("Add")}
                </Button>
              )}
            </Person>
          )}
          {add.error && <p className="text-xs text-alert">{describeError(add.error)}</p>}
        </form>
      ) : (
        <p className="text-xs text-fog">{t("There can be five people at most.")}</p>
      )}
    </Modal>
  );
}

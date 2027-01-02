/**
 * The partner's own icons and pictures. A layout names them `own:<file>`; the file comes through Rust from the SideKick server and is put
 * into a CSS variable of the whole page, so whatever draws one needs only its name.
 */
import { useEffect } from "react";
import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { call } from "@/lib/ipc";

const PREFIX = "own:";
/** The fields that name one. A text may say anything. */
const FIELDS = new Set(["icon", "titleIcon", "picture"]);
const isOwn = (field: string, value: unknown): value is string =>
  FIELDS.has(field) && typeof value === "string" && value.startsWith(PREFIX);

/** The files a layout, or a part of one, uses. */
export function ownFiles(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(ownFiles);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([field, v]) => (isOwn(field, v) ? [v.slice(PREFIX.length)] : ownFiles(v)));
}

/** The same without the pictures that are not among `known`: a colour or the usual icon takes their place. */
export function onlyFiles<T>(value: T, known: ReadonlySet<string>): T {
  if (Array.isArray(value)) return value.map((v) => onlyFiles(v, known)) as T;
  if (!value || typeof value !== "object") return value;
  const kept = Object.entries(value).filter(([field, v]) => !isOwn(field, v) || known.has(v.slice(PREFIX.length)));
  return Object.fromEntries(kept.map(([field, v]) => [field, onlyFiles(v, known)])) as T;
}

const variable = (file: string) => `--own-${file.replace(".", "-")}`;
/** For `background`: nothing until the file is here. */
export const pictureVar = (name: string) => `var(${variable(name.slice(PREFIX.length))}, none)`;

/** `waiting`: no admin has approved it yet, so only its people and admins get it, with their token. */
export const pictureFile = (file: string, waiting = false) =>
  queryOptions({
    queryKey: ["partner-picture", file],
    queryFn: () => call<ArrayBuffer>("partners_media_file", { id: file, waiting }),
    // A file never changes: a new upload has a new name.
    staleTime: Infinity,
    retry: false,
  });

/** What is on the page now, and how many places want each. */
const shown = new Map<string, { users: number; url?: string }>();

const release = (file: string) => {
  const entry = shown.get(file);
  if (!entry || --entry.users > 0) return;
  shown.delete(file);
  document.documentElement.style.removeProperty(variable(file));
  if (entry.url) URL.revokeObjectURL(entry.url);
};

/** Loads the files and keeps them on the page while the caller is there. One that does not come stays a colour. */
export function useOwnPictures(files: readonly string[], waiting: readonly string[] = []): void {
  const client = useQueryClient();
  const wanted = [...new Set(files)].sort().join(" ");
  const unapproved = waiting.join(" ");
  useEffect(() => {
    const names = wanted ? wanted.split(" ") : [];
    for (const file of names) {
      const entry = shown.get(file) ?? { users: 0 };
      entry.users++;
      shown.set(file, entry);
      if (entry.url) continue;
      client.fetchQuery(pictureFile(file, unapproved.split(" ").includes(file))).then(
        (data) => {
          if (shown.get(file) !== entry || entry.url) return;
          entry.url = URL.createObjectURL(new Blob([data], { type: file.endsWith(".png") ? "image/png" : "image/jpeg" }));
          document.documentElement.style.setProperty(variable(file), `url("${entry.url}")`);
        },
        () => {},
      );
    }
    // After the next effect has taken what it still wants, so that is not loaded again.
    return () => void setTimeout(() => names.forEach(release));
  }, [wanted, unapproved, client]);
}

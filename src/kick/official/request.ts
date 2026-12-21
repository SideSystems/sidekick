import type { z } from "zod";
import { call } from "@/lib/ipc";
import { KickError } from "@/kick/errors";
import { t } from "@/i18n";

type Query = Array<[string, string]>;

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Query;
  body?: unknown;
  /** `user` fails with `unauthorized` unless signed in. */
  auth?: "auto" | "user";
}

/** Calls the documented public API (api.kick.com) through the Rust layer. */
export async function official<T>(path: string, schema: z.ZodType<T>, options: RequestOptions = {}): Promise<T> {
  const raw = await call<unknown>("kick_request", {
    request: {
      api: "official",
      method: options.method ?? "GET",
      path,
      query: options.query ?? [],
      body: options.body ?? null,
      auth: options.auth ?? "auto",
    },
  });
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new KickError(
      "invalid_response",
      t("Unexpected response from {path}: {v2}", { path: path, v2: parsed.error.issues[0]?.message ?? "" }),
    );
  }
  return parsed.data;
}

export function repeatParam(name: string, values: ReadonlyArray<string | number>): Query {
  return values.map((value) => [name, String(value)]);
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

/** Kick sends empty strings for "none"; normalise to null. */
export function nonEmpty(value: string | null | undefined): string | null {
  return value ? value : null;
}

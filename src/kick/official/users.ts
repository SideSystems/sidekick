import { z } from "zod";
import { KickError } from "@/kick/errors";
import type { KickUser } from "@/kick/types";
import { chunk, nonEmpty, official, repeatParam } from "./request";
import { t } from "@/i18n";

const MAX_IDS = 50;

const UserSchema = z.object({
  user_id: z.number(),
  name: z.string(),
  profile_picture: z.string().nullish(),
});

const ResponseSchema = z.object({ data: z.array(UserSchema) });

function toUser(raw: z.infer<typeof UserSchema>): KickUser {
  return { id: raw.user_id, name: raw.name, avatarUrl: nonEmpty(raw.profile_picture) };
}

/** The signed-in user (requires a user token with `user:read`). */
export async function getCurrentUser(): Promise<KickUser> {
  const response = await official("/public/v1/users", ResponseSchema, { auth: "user" });
  const [user] = response.data;
  if (!user) throw new KickError("invalid_response", t("Kick returned no user for this session"));
  return toUser(user);
}

export async function getUsers(ids: readonly number[]): Promise<KickUser[]> {
  const batches = chunk(ids, MAX_IDS).map((batch) => official("/public/v1/users", ResponseSchema, { query: repeatParam("id", batch) }));
  return (await Promise.all(batches)).flatMap((response) => response.data.map(toUser));
}

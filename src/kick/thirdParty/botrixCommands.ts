/**
 * Botrix's public command list for a Kick channel (the data behind botrix.live/k/<channel>/commands). The native layer asks for it,
 * because Botrix sends no CORS header; the answer is an array of `{ cmd, msg, mods }`, or `{ "error": true }` for a channel it
 * does not know.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { cleanName, type ChannelCommand } from "./botCommands";

const MAX_COMMANDS = 500;

const RowSchema = z.object({
  cmd: z.string().min(1).max(60),
  msg: z.string().max(2000).catch(""),
  /** 1 for a command only moderators can use. */
  mods: z.union([z.number(), z.boolean()]).catch(0),
});

/** The commands in a Botrix answer; rows that do not fit are skipped, and an answer that is no list has none. */
export function parseBotrixCommands(raw: unknown): ChannelCommand[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_COMMANDS).flatMap((item) => {
    const row = RowSchema.safeParse(item);
    if (!row.success) return [];
    const name = cleanName(row.data.cmd);
    if (!name || /\s/.test(name)) return [];
    return [
      {
        name,
        aliases: [],
        reply: row.data.msg,
        sources: ["botrix" as const],
        modOnly: Number(row.data.mods) > 0,
        cost: null,
        cooldownS: null,
      },
    ];
  });
}

export async function getBotrixCommands(slug: string): Promise<ChannelCommand[]> {
  return parseBotrixCommands(await call<unknown>("botrix_commands", { slug }));
}

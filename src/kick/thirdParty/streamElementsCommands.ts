/**
 * StreamElements' public command list for a Kick channel (the data behind streamelements.com/<channel>/commands). The native layer
 * finds the channel (only a Kick channel owned by this Kick user counts) and asks for the list; the answer is an array of commands.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { cleanName, type ChannelCommand } from "./botCommands";

const MAX_COMMANDS = 500;
/** StreamElements' access levels: 100 everyone, 250 regulars, 300 subscribers, 400 moderators, 500 super moderators, 1000 the owner. */
const MODERATOR_LEVEL = 400;

const RowSchema = z.object({
  command: z.string().min(1).max(60),
  aliases: z.array(z.string().max(60)).max(20).catch([]),
  reply: z.string().max(2000).catch(""),
  enabled: z.boolean(),
  hidden: z.boolean().catch(false),
  cost: z.number().catch(0),
  accessLevel: z.number().catch(100),
  cooldown: z.object({ user: z.number().catch(0), global: z.number().catch(0) }).catch({ user: 0, global: 0 }),
});

/** The commands in a StreamElements answer that are switched on and not hidden; rows that do not fit are skipped. */
export function parseStreamElementsCommands(raw: unknown): ChannelCommand[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_COMMANDS).flatMap((item) => {
    const row = RowSchema.safeParse(item);
    if (!row.success || !row.data.enabled || row.data.hidden) return [];
    const name = cleanName(row.data.command);
    if (!name || /\s/.test(name)) return [];
    const cooldown = Math.max(row.data.cooldown.user, row.data.cooldown.global);
    return [
      {
        name,
        aliases: row.data.aliases.map(cleanName).filter((a) => a && !/\s/.test(a)),
        reply: row.data.reply,
        sources: ["streamelements" as const],
        modOnly: row.data.accessLevel >= MODERATOR_LEVEL,
        cost: row.data.cost > 0 ? row.data.cost : null,
        cooldownS: cooldown > 0 ? cooldown : null,
      },
    ];
  });
}

export async function getStreamElementsCommands(slug: string, kickUserId: number): Promise<ChannelCommand[]> {
  return parseStreamElementsCommands(await call<unknown>("streamelements_commands", { slug, kickUserId }));
}

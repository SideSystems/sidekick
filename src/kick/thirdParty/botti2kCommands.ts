/**
 * botti2K's public command list for a Kick channel (botti2k.com/<channel>/commands.json): `{ channel, commands: [{ triggers, type,
 * response | description, mod? }] }`. The native layer asks for it, because the site sends no CORS header, and a channel without
 * botti2K has no such page. The first trigger is the command's name and the others are its aliases. `description` is the
 * streamer's user-friendly text and is shown when set; a "simple" command without one (null) shows its raw `response` instead.
 */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { cleanName, type ChannelCommand } from "./botCommands";

const MAX_COMMANDS = 500;

const RowSchema = z.object({
  triggers: z.array(z.string().max(60)).min(1).max(20),
  response: z.string().max(2000).optional().catch(undefined),
  description: z.string().max(2000).optional().catch(undefined),
  mod: z.boolean().catch(false),
});

/** The commands in botti2K's answer; rows that do not fit, or whose triggers have no "!", are skipped. */
export function parseBotti2kCommands(raw: unknown): ChannelCommand[] {
  const list = z.object({ commands: z.array(z.unknown()) }).safeParse(raw);
  if (!list.success) return [];
  return list.data.commands.slice(0, MAX_COMMANDS).flatMap((item) => {
    const row = RowSchema.safeParse(item);
    if (!row.success) return [];
    const names = row.data.triggers
      .filter((t) => t.startsWith("!"))
      .map(cleanName)
      .filter((n) => n && !/\s/.test(n));
    const [name, ...aliases] = names;
    if (!name) return [];
    return [
      {
        name,
        aliases: aliases.filter((a) => a !== name),
        reply: row.data.description || row.data.response || "",
        sources: ["botti2k" as const],
        modOnly: row.data.mod,
        cost: null,
        cooldownS: null,
      },
    ];
  });
}

export async function getBotti2kCommands(slug: string): Promise<ChannelCommand[]> {
  return parseBotti2kCommands(await call<unknown>("botti2k_commands", { slug }));
}

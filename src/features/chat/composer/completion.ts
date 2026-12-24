import type { Emote } from "@/kick/emotes";
import type { ChannelCommand } from "@/kick/thirdParty/botCommands";
import type { CompletionTarget } from "../composerText";
import type { MOD_COMMAND_HELP } from "../modCommands";

export type CommandHelpEntry = (typeof MOD_COMMAND_HELP)[number];

export interface Completion {
  target: CompletionTarget;
  emotes: Emote[];
  users: string[];
  /** The commands that fit a name being typed after "/". */
  commands: CommandHelpEntry[];
  /** The bots' commands that fit a name being typed after "!". */
  bots: ChannelCommand[];
  /** The usual values for a command's argument (1m, 10m, on, off…). */
  values: string[];
  index: number;
  /** The viewer moved through the list (Tab or the arrows): only then does Enter take a usual value instead of sending. */
  engaged?: boolean;
}

/** Nothing to offer yet for `target`; the caller fills the list of its kind. */
export function emptyCompletion(target: CompletionTarget): Completion {
  return { target, emotes: [], users: [], commands: [], bots: [], values: [], index: 0 };
}

/** How many there are to choose from. */
export function completionCount({ emotes, users, commands, bots, values }: Completion): number {
  return Math.max(emotes.length, users.length, commands.length, bots.length, values.length);
}

/** What accepting the one at `index` writes into the message. */
export function completionValue({ target, ...lists }: Completion, index: number): string | undefined {
  switch (target.kind) {
    case "emote":
      return lists.emotes[index]?.name;
    case "command": {
      const command = lists.commands[index];
      return command && `/${command.name}`;
    }
    case "bot": {
      const bot = lists.bots[index];
      return bot && `!${bot.name}`;
    }
    case "value":
      return lists.values[index];
    case "user": {
      const user = lists.users[index];
      return user && (target.plain ? user : `@${user}`);
    }
  }
}

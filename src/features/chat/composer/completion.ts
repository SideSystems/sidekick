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

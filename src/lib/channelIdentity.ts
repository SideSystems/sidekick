import { z } from "zod";

export const ChannelIdentitySchema = z.object({
  slug: z.string(),
  userId: z.number(),
  name: z.string(),
  avatarUrl: z.string().nullable(),
  /** Absent on Kick channels (and on everything saved before other platforms). */
  platform: z.enum(["kick", "twitch"]).optional(),
});

/** Who a channel is, on any platform: enough to list it and to follow it. */
export type ChannelIdentity = z.infer<typeof ChannelIdentitySchema>;

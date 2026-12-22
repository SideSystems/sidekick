/** The colour of the user's name in Twitch chat (Helix). The same in every channel. */
import { z } from "zod";
import { call } from "@/lib/ipc";
import { helix } from "./session";

export const COLOR_SCOPE = "user:manage:chat_color";

/** The colours anyone may pick, by the name Twitch takes; any other needs Turbo or Prime. */
export const TWITCH_COLORS: ReadonlyArray<{ name: string; hex: string }> = [
  { name: "red", hex: "#FF0000" },
  { name: "blue", hex: "#0000FF" },
  { name: "green", hex: "#008000" },
  { name: "firebrick", hex: "#B22222" },
  { name: "coral", hex: "#FF7F50" },
  { name: "yellow_green", hex: "#9ACD32" },
  { name: "orange_red", hex: "#FF4500" },
  { name: "sea_green", hex: "#2E8B57" },
  { name: "golden_rod", hex: "#DAA520" },
  { name: "chocolate", hex: "#D2691E" },
  { name: "cadet_blue", hex: "#5F9EA0" },
  { name: "dodger_blue", hex: "#1E90FF" },
  { name: "hot_pink", hex: "#FF69B4" },
  { name: "blue_violet", hex: "#8A2BE2" },
  { name: "spring_green", hex: "#00FF7F" },
];

const ColorSchema = z.object({ data: z.array(z.object({ color: z.string() })) });

/** "" when the user never chose one. */
export async function getTwitchColor(userId: string): Promise<string> {
  return ColorSchema.parse(await helix("/chat/color", [["user_id", userId]])).data[0]?.color ?? "";
}

/** What Twitch is asked for: a free colour by its name, any other as it is. */
export function colorParam(hex: string): string {
  return TWITCH_COLORS.find((c) => c.hex === hex.toUpperCase())?.name ?? hex.toUpperCase();
}

export async function setTwitchColor(hex: string): Promise<void> {
  await call("twitch_set_color", { color: colorParam(hex) });
}

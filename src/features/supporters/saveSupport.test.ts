import { beforeEach, expect, it, vi } from "vitest";
import { useSession } from "@/features/auth/session";
import { DEFAULT_LOOK } from "./looks";
import { saveSupport, type MySupport } from "./mySupport";
import { SupportersSchema, useSupportersStore } from "./supporters";

vi.mock("@/lib/ipc", () => ({ call: vi.fn(async () => null) }));
vi.mock("@/lib/persist", async (original) => ({ ...(await original<object>()), writePersisted: vi.fn(async () => {}) }));

const row = { kickUserId: 42, twitchLogin: null, tier: 1, past: false, look: DEFAULT_LOOK, accent: false, since: "2026-08-05" };
const me = (background: MySupport["background"]) =>
  ({ background, look: DEFAULT_LOOK, totalDays: 126, number: 7, badgeHidden: false }) as MySupport;
const wearOwn = async (background: MySupport["background"]) => {
  await saveSupport({ look: { ...DEFAULT_LOOK, background: "own" } }, me(background));
  const mine = useSupportersStore.getState().byKickId.get(42);
  return [mine?.look.background, mine?.ownBackground];
};

beforeEach(() => {
  useSession.setState({ phase: "signed_in", user: { id: 42, name: "NightOwl", avatarUrl: null } as never });
  const [mine] = SupportersSchema.parse([row]);
  useSupportersStore.setState({ json: "", byKickId: new Map([[42, mine!]]) });
});

it("shows an approved background of one's own in chat at once", async () => {
  expect(await wearOwn({ id: "a.mp4", status: "approved" })).toEqual(["own", "a.mp4"]);
});

it("shows the basic background while the own one waits, as others see it", async () => {
  expect(await wearOwn({ id: "a.mp4", status: "pending" })).toEqual(["gradient", null]);
});

import { describe, expect, it, vi } from "vitest";

const call = vi.fn();
vi.mock("@/lib/ipc", () => ({ call: (...args: unknown[]) => call(...args) }));

const { getModEvents } = await import("./modTools");
const { describe: describeEvent } = await import("@/features/moddash/ModActions");

describe("unban requests in the mod actions", () => {
  it("name the viewer who asked and the moderator who decided", async () => {
    const user = { id: 1, slug: "viewer", username: "viewer" };
    call.mockResolvedValueOnce({
      data: {
        events: [
          {
            event_type: "UnbanRequestApproved",
            created_at: "2026-12-14T15:52:40Z",
            event_data: { user, moderator: { username: "NightOwl" } },
          },
          { event_type: "UnbanRequestSubmitted", created_at: "2026-12-14T15:51:57Z", event_data: { user } },
        ],
      },
    });
    const [approved, submitted] = await getModEvents(68125128);
    expect(approved).toMatchObject({ by: "NightOwl", subject: "viewer" });
    expect(submitted).toMatchObject({ by: null, subject: "viewer" });
    expect(describeEvent(approved!)).toEqual({ title: "viewer", line: "was unbanned on request by NightOwl" });
    expect(describeEvent(submitted!)).toEqual({ title: "viewer", line: "asked to be unbanned" });
  });
});

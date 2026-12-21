import { describe, expect, it } from "vitest";
import { toChatEvent } from "@/kick/unofficial/chatPayloads";
import { CHAT_TESTS } from "./TestEventsPage";

describe("test events", () => {
  it.each(CHAT_TESTS.map((test) => [test.id, test] as const))("%s becomes a chat row", (_id, test) => {
    const [name, payload] = test.event("Tester");
    const event = toChatEvent(name, payload);
    expect(event?.type).toBe("message");
  });

  it("gives every test a different id", () => {
    expect(new Set(CHAT_TESTS.map((test) => test.id)).size).toBe(CHAT_TESTS.length);
  });
});

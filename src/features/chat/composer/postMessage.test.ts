import { beforeEach, describe, expect, it, vi } from "vitest";
import { KickError } from "@/kick/errors";
import { sendChatMessage } from "@/kick/official/chat";
import { sendChatViaWebsite } from "@/kick/unofficial/chatSend";
import { postMessage } from "./postMessage";

vi.mock("@/kick/official/chat", () => ({ sendChatMessage: vi.fn() }));
vi.mock("@/kick/unofficial/chatSend", () => ({ sendChatViaWebsite: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logInfo: vi.fn() }));

const official = vi.mocked(sendChatMessage);
const website = vi.mocked(sendChatViaWebsite);
const message = { slug: "ann", broadcasterUserId: 7, content: "hi", websiteRoom: 42 };
const refusal = (status: number) => new KickError("http", "refused", { status });

beforeEach(() => {
  official.mockReset().mockResolvedValue(undefined);
  website.mockReset().mockResolvedValue(undefined);
});

describe("postMessage", () => {
  it("sends through kick.com alone when it takes the message", async () => {
    const webReply = { messageId: "m1", content: "hello", senderId: 3, username: "bob" };
    await postMessage({ ...message, webReply });
    expect(website).toHaveBeenCalledExactlyOnceWith(42, "hi", webReply);
    expect(official).not.toHaveBeenCalled();
  });

  it("uses the public API alone without a website room", async () => {
    await postMessage({ ...message, websiteRoom: null, replyToId: "m1" });
    expect(official).toHaveBeenCalledExactlyOnceWith(7, "hi", "m1");
    expect(website).not.toHaveBeenCalled();
  });

  it.each([401, 403, 404, 419])("goes to the public API after a %i from kick.com", async (status) => {
    website.mockRejectedValue(refusal(status));
    await postMessage(message);
    expect(official).toHaveBeenCalledExactlyOnceWith(7, "hi", undefined);
  });

  // The message may be in the chat already, or the refusal is about the message itself: a second try could post it twice.
  it.each([
    ["a refused message", refusal(400)],
    ["a server error", refusal(500)],
    ["slow mode", new KickError("rate_limited", "slow")],
    ["a lost connection", new KickError("network", "gone")],
  ])("does not send again after %s", async (_name, error) => {
    website.mockRejectedValue(error);
    await expect(postMessage(message)).rejects.toBe(error);
    expect(official).not.toHaveBeenCalled();
  });

  it("passes on the refusal of the public API", async () => {
    const banned = refusal(403);
    website.mockRejectedValue(refusal(401));
    official.mockRejectedValue(banned);
    await expect(postMessage(message)).rejects.toBe(banned);
  });
});

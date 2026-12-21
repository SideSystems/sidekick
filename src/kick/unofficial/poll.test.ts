import { describe, expect, it } from "vitest";
import { mergeOwnVote } from "@/features/chat/chatBuffer";
import { toChatEvent } from "./chatPayloads";
import { parsePoll } from "./poll";

const NOW = 1_000_000;
const raw = {
  title: "Next game?",
  options: [
    { id: 1, label: "Cyberpunk", votes: 4 },
    { id: 2, label: "Hades", votes: 9 },
  ],
  duration: 60,
  remaining: 42,
  result_display_duration: 15,
  has_voted: true,
  voted_option_id: 2,
};

describe("parsePoll", () => {
  it("reads the options, the deadline and how the viewer voted", () => {
    expect(parsePoll(raw, NOW)).toEqual({
      title: "Next game?",
      options: [
        { id: 1, label: "Cyberpunk", votes: 4 },
        { id: 2, label: "Hades", votes: 9 },
      ],
      endsAt: NOW + 42_000,
      resultsUntil: NOW + 57_000,
      durationMs: 60_000,
      hasVoted: true,
      votedOptionId: 2,
    });
  });

  it("treats missing votes and vote info as zero and not voted", () => {
    const poll = parsePoll({ title: "t", options: [{ id: 1, label: "a" }], remaining: 5 }, NOW);
    expect(poll?.options[0]?.votes).toBe(0);
    expect(poll?.hasVoted).toBe(false);
    expect(poll?.durationMs).toBeNull();
    expect(poll?.votedOptionId).toBeNull();
  });

  it("rejects anything that is not a poll", () => {
    expect(parsePoll(null)).toBeNull();
    expect(parsePoll({ title: "t", options: [] })).toBeNull();
    expect(parsePoll({ options: [{ id: 1, label: "a" }] })).toBeNull();
  });
});

describe("poll events", () => {
  const BS = String.fromCharCode(92);
  const name = (event: string) => `App${BS}Events${BS}${event}`;

  it("turns an update into a poll and a delete into none", () => {
    const update = toChatEvent(name("PollUpdateEvent"), { poll: raw });
    expect(update?.type === "poll" && update.poll?.title).toBe("Next game?");
    expect(toChatEvent(name("PollDeleteEvent"), {})).toEqual({ type: "poll", poll: null });
  });
});

describe("mergeOwnVote", () => {
  const mine = parsePoll(raw, NOW);
  const update = parsePoll({ ...raw, has_voted: undefined, voted_option_id: undefined }, NOW);

  it("keeps how we voted when an update of the same poll doesn't say", () => {
    expect(mergeOwnVote(mine, update)).toMatchObject({ hasVoted: true, votedOptionId: 2 });
  });

  it("takes a different poll as it comes", () => {
    const other = parsePoll({ ...raw, title: "Another", has_voted: undefined }, NOW);
    expect(mergeOwnVote(mine, other)?.hasVoted).toBe(false);
    expect(mergeOwnVote(mine, null)).toBeNull();
  });
});

import { expect, it, vi } from "vitest";

type Handler = (event: { payload: unknown }) => void;
const bus = vi.hoisted(() => ({ handlers: new Map<string, Handler[]>(), label: "main" }));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, handler: Handler) => {
    bus.handlers.set(name, [...(bus.handlers.get(name) ?? []), handler]);
    return Promise.resolve(() => undefined);
  },
  emit: (name: string, payload?: unknown) => {
    for (const handler of bus.handlers.get(name) ?? []) handler({ payload });
    return Promise.resolve();
  },
}));
vi.mock("@/app/openInApp", () => ({ windowLabel: () => bus.label }));

it("finds a song that was already playing in SideChat when the main window opens", async () => {
  bus.label = "sidechat";
  const sideChat = await import("./songPlayer");
  sideChat.useSongPlayer.setState({ playing: true });
  sideChat.answerPlaying();

  vi.resetModules();
  const main = await import("./songPlayer");
  expect(main.useSongPlayer).not.toBe(sideChat.useSongPlayer);
  // Both share the mocked label, so SideChat's answer is taken while the main window's own check runs as "main".
  const answers: unknown[] = [];
  bus.handlers.set("song://playing", [(event) => answers.push(event.payload)]);
  main.watchPlayingElsewhere();
  await vi.waitFor(() => expect(answers).toEqual([{ window: "sidechat", playing: true }]));
  bus.label = "main";
  for (const handler of bus.handlers.get("song://playing") ?? []) handler({ payload: answers[0] });
  expect(main.useSongPlayer.getState().elsewhere).toEqual(["sidechat"]);
});

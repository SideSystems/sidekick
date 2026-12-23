import { beforeEach, describe, expect, it } from "vitest";
import { setChannelSound, useSettings } from "@/features/settings/settings";
import { usePanelSound } from "./panelSound";

const heard = (slug: string) => !useSettings.getState().muted && !usePanelSound.getState().muted.includes(slug);

beforeEach(() => {
  useSettings.setState({ muted: false, volume: 0.5, channelVolumes: {} });
  usePanelSound.setState({ panels: 2, muted: [], playing: ["rivercat", "twitch:spajkk"] });
});

describe("the sound of panels", () => {
  it("mutes and unmutes one panel, not the others", () => {
    setChannelSound("rivercat", { muted: true });
    expect([heard("rivercat"), heard("twitch:spajkk")]).toEqual([false, true]);
    setChannelSound("rivercat", { muted: false });
    expect([heard("rivercat"), heard("twitch:spajkk")]).toEqual([true, true]);
  });

  it("leaves the others silent when one is unmuted in a muted app", () => {
    useSettings.setState({ muted: true });
    setChannelSound("rivercat", { muted: false });
    expect([heard("rivercat"), heard("twitch:spajkk")]).toEqual([true, false]);
  });

  it("mutes the app when there is one panel, as before", () => {
    usePanelSound.setState({ panels: 1, muted: ["rivercat"], playing: ["rivercat"] });
    setChannelSound("rivercat", { muted: true });
    expect([useSettings.getState().muted, usePanelSound.getState().muted]).toEqual([true, []]);
  });
});

import { create } from "zustand";

export type PointsPanelView = "rewards" | "prediction";

/**
 * The points panel under the message box (rewards, and the prediction to bet on): open or not,
 * and which part. The prediction strip above the chat opens it, so this is shared.
 */
export const usePointsPanel = create<{ open: boolean; view: PointsPanelView }>(() => ({ open: false, view: "rewards" }));

export function openPointsPanel(view: PointsPanelView): void {
  usePointsPanel.setState({ open: true, view });
}

export function closePointsPanel(): void {
  usePointsPanel.setState({ open: false });
}

export function setPointsPanelView(view: PointsPanelView): void {
  usePointsPanel.setState({ view });
}

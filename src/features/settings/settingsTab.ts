import type { ReactNode } from "react";
import type { IconType } from "@/components/IconType";

/**
 * One block of a settings page: a heading with the cards under it. On a page with several, each block is an
 * entry in the sidebar's drawer under the page. Ids are unique across all pages and blocks.
 */
export interface SettingsTab {
  id: string;
  label: string;
  icon: IconType;
  description: string;
  /** Skips the block's own heading (its card already says what it is). */
  bare?: boolean;
  render(): ReactNode;
}

/** A page in the settings sidebar. With three or more blocks, clicking it unfolds them as a list under it. */
export interface SettingsPage {
  id: string;
  label: string;
  icon: IconType;
  description: string;
  groups: SettingsTab[];
}

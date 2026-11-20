// src/settings/tabs.ts — Settings' tabs, and what each tab's component is given.
import type { HighlightSettings, Settings } from "../tauri";
import type { TabInfo } from "../ui/TabBar";

export const TABS = [
  { id: "general", label: "General", icon: "settings" },
  { id: "highlight", label: "Highlight", icon: "highlight" },
  { id: "voice", label: "Voice", icon: "voice" },
  { id: "permissions", label: "Permissions", icon: "lock" },
  { id: "updates", label: "Updates", icon: "updates" },
] as const satisfies readonly TabInfo<string>[];

export type TabId = (typeof TABS)[number]["id"];

/** The tab named by a "show-tab" event, or null for anything else. */
export function asTab(value: unknown): TabId | null {
  return TABS.find((tab) => tab.id === value)?.id ?? null;
}

/** The window's title on `tab`: the tab's name, as System Settings does. */
export function tabTitle(tab: TabId): string {
  return TABS.find((t) => t.id === tab)!.label;
}

/** What a tab gets: the settings on screen, and a way to save changes (one at a time; see saves.ts). */
export interface TabProps {
  settings: Settings;
  save: (changes: Partial<Settings>) => void;
}

/** The Highlight tab also gets its own save (built on the newest highlight), and the colour being dragged. */
export interface HighlightTabProps extends TabProps {
  saveHighlight: (changes: Partial<HighlightSettings>) => void;
  color: string | null;
  setColor: (color: string) => void;
}

/** A pop-up menu: whether its list shows, and the option the keys are on. */
export interface MenuState {
  open: boolean;
  active: number;
}

/**
 * What a key does to a pop-up menu of `count` options, `selected` being the one in use: closed, ↓ ↑ Return and Space
 * open it at the one in use; open, ↓ and ↑ move (stopping at the ends), Home and End jump, Return and Space choose,
 * Esc closes without choosing. Null: the key isn't the menu's.
 */
export function menuKey(menu: MenuState, key: string, count: number, selected: number): { state: MenuState; chosen: number | null } | null {
  if (!menu.open) {
    return ["ArrowDown", "ArrowUp", "Enter", " "].includes(key) ? { state: { open: true, active: selected }, chosen: null } : null;
  }
  const at = (active: number) => ({ state: { open: true, active }, chosen: null });
  switch (key) {
    case "ArrowDown":
      return at(Math.min(menu.active + 1, count - 1));
    case "ArrowUp":
      return at(Math.max(menu.active - 1, 0));
    case "Home":
      return at(0);
    case "End":
      return at(count - 1);
    case "Enter":
    case " ":
      return { state: { open: false, active: menu.active }, chosen: menu.active };
    case "Escape":
      return { state: { open: false, active: selected }, chosen: null };
    default:
      return null;
  }
}

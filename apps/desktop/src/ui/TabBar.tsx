import { useRef } from "react";
import { Icon, type IconName } from "./Icon";
import { nextTab } from "./tabs";

export interface TabInfo<T extends string> {
  id: T;
  label: string;
  icon: IconName;
}

/** The tab bar under a window's title, as in System Settings: an icon over each name. A tab list: ← and → move to the
 * next tab and show it, Home and End to the first and last. Each tab controls the panel `panelId`. */
export function TabBar<T extends string>({
  label,
  tabs,
  value,
  onChange,
  panelId,
}: {
  label: string;
  tabs: readonly TabInfo<T>[];
  value: T;
  onChange: (next: T) => void;
  panelId: string;
}) {
  const buttons = useRef(new Map<T, HTMLButtonElement>());
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => {
        const on = tab.id === value;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`tab-${tab.id}`}
            aria-selected={on}
            aria-controls={panelId}
            tabIndex={on ? 0 : -1}
            className={on ? "tab on" : "tab"}
            ref={(button) => {
              if (button) buttons.current.set(tab.id, button);
              else buttons.current.delete(tab.id);
            }}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              if (event.metaKey || event.altKey || event.ctrlKey) return;
              const next = nextTab(
                tabs.map((t) => t.id),
                tab.id,
                event.key,
              );
              if (next === null) return;
              event.preventDefault();
              onChange(next);
              buttons.current.get(next)?.focus();
            }}
          >
            <Icon name={tab.icon} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

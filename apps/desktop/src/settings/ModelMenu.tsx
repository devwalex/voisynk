import { useId, useState } from "react";
import { Icon } from "../ui/Icon";
import { menuKey, type MenuState } from "./menu";
import type { SpeechModel } from "./models";

/**
 * The speech model, as a pop-up of our own (a native <select> couldn't later show a download's progress or a remove
 * button): a button showing the model in use, and a list moved through with the keys (menu.ts). Focus stays on the
 * button; the list follows it with aria-activedescendant.
 */
export function ModelMenu({ models, value, onChoose }: { models: SpeechModel[]; value: string; onChoose: (id: string) => void }) {
  const listId = useId();
  const selected = Math.max(
    0,
    models.findIndex((model) => model.id === value),
  );
  const [menu, setMenu] = useState<MenuState>({ open: false, active: selected });
  const choose = (index: number) => {
    setMenu({ open: false, active: index });
    if (models[index].id !== value) onChoose(models[index].id);
  };
  return (
    <div className="model-menu">
      <button
        type="button"
        role="combobox"
        className="menu-button"
        aria-label="Speech model"
        aria-haspopup="listbox"
        aria-expanded={menu.open}
        aria-controls={listId}
        aria-activedescendant={menu.open ? `${listId}-${menu.active}` : undefined}
        onClick={() => setMenu(menu.open ? { ...menu, open: false } : { open: true, active: selected })}
        onBlur={() => setMenu((now) => ({ ...now, open: false }))}
        onKeyDown={(event) => {
          const step = menuKey(menu, event.key, models.length, selected);
          if (!step) return;
          event.preventDefault();
          if (step.chosen !== null) choose(step.chosen);
          else setMenu(step.state);
        }}
      >
        <span>{models[selected].name}</span>
        <Icon name="chevronDown" />
      </button>
      {menu.open && (
        <ul className="menu-list" role="listbox" id={listId} aria-label="Speech models">
          {models.map((model, i) => (
            <li
              key={model.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === selected}
              className={i === menu.active ? "active" : undefined}
              onMouseDown={(event) => event.preventDefault()} // keep the focus on the button
              onClick={() => choose(i)}
            >
              <span>{model.name}</span>
              {i === selected && (
                <span className="menu-note">
                  <Icon name="check" /> In use
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

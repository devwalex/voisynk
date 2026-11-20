import { useId, useRef } from "react";
import { moved, POSITIONS, type Choice } from "./positions";

/** The five places the panel can show, each a tiny screen with the panel drawn where it would be. A radio group:
 * click one, or move with the arrow keys (which choose as they move, as radio buttons do). */
export function PanelPositionPicker({
  value,
  onChange,
  labelledBy,
}: {
  value: Choice;
  onChange: (next: Choice) => void;
  /** The id of a visible label for the group; without one it's named "Where the panel shows". */
  labelledBy?: string;
}) {
  const detailId = useId();
  const buttons = useRef(new Map<Choice, HTMLButtonElement>());
  return (
    <div className="positions" role="radiogroup" aria-label={labelledBy ? undefined : "Where the panel shows"} aria-labelledby={labelledBy}>
      {POSITIONS.map((position) => {
        const on = position.value === value;
        return (
          <button
            key={position.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-describedby={position.detail ? `${detailId}-${position.value}` : undefined}
            tabIndex={on ? 0 : -1}
            className={on ? "position on" : "position"}
            ref={(button) => {
              if (button) buttons.current.set(position.value, button);
              else buttons.current.delete(position.value);
            }}
            onClick={() => onChange(position.value)}
            onKeyDown={(event) => {
              if (event.metaKey || event.altKey || event.ctrlKey) return;
              const next = moved(position.value, event.key);
              if (!next) return;
              event.preventDefault();
              onChange(next);
              buttons.current.get(next)?.focus();
            }}
          >
            <span className={`screen at-${position.value}`} aria-hidden="true">
              <span className="menubar" />
              {position.value === "text" && (
                <>
                  <span className="text-line one" />
                  <span className="text-line two" />
                  <span className="text-line three" />
                </>
              )}
              <span className="mini-panel" />
            </span>
            <span className="position-name">{position.label}</span>
            {position.detail && <span className="position-detail" id={`${detailId}-${position.value}`}>{position.detail}</span>}
          </button>
        );
      })}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { commands, type Rect } from "../tauri";
import { dragBox } from "./drag";

/** The box picker: drag a box over the screen to read the text in it; Esc cancels. */
export function Picker() {
  const start = useRef<{ x: number; y: number } | null>(null);
  const [box, setBox] = useState<Rect | null>(null);

  function finish(rect: Rect | null) {
    start.current = null;
    setBox(null);
    void commands.pickerDone(rect);
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && finish(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="picker-surface"
      onMouseDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
        setBox(null);
      }}
      onMouseMove={(e) => start.current && setBox(dragBox(start.current, { x: e.clientX, y: e.clientY }, 0))}
      onMouseUp={(e) => start.current && finish(dragBox(start.current, { x: e.clientX, y: e.clientY }))}
    >
      <div className="picker-hint">Drag a box around the text to read · Esc to cancel</div>
      {box && <div className="picker-box" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />}
    </div>
  );
}

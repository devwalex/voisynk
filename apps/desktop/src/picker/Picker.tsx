import { useEffect, useRef, useState, type PointerEvent } from "react";
import { commands, type Rect } from "../tauri";
import { clamp, dragBox } from "./drag";

/** Where the pointer is, kept inside the window: a drag can end past its edge, or on another display. */
const at = (e: PointerEvent) => clamp({ x: e.clientX, y: e.clientY }, { width: window.innerWidth, height: window.innerHeight });

/** The box picker: drag a box over the screen to read the text in it; Esc cancels. */
export function Picker() {
  const start = useRef<{ x: number; y: number } | null>(null);
  // The app waits for one answer per show; a second (Esc after the drag ended, say) would begin another reading.
  const answered = useRef(false);
  const [box, setBox] = useState<Rect | null>(null);

  function finish(rect: Rect | null) {
    start.current = null;
    setBox(null);
    if (answered.current) return;
    answered.current = true;
    void commands.pickerDone(rect);
  }

  useEffect(() => {
    // The page stays loaded between uses, so each show starts clean, even when the last was hidden mid-drag.
    const reset = () => {
      start.current = null;
      answered.current = false;
      setBox(null);
    };
    const onVisible = () => document.visibilityState === "visible" && reset();
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && finish(null);
    window.addEventListener("focus", reset);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("focus", reset);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <div
      className="picker-surface"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        // Captured, so the drag's end reaches the picker wherever the button comes up.
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = at(e);
        setBox(null);
      }}
      onPointerMove={(e) => {
        if (!start.current) return;
        // No button held: a drag left over from before a hide, not one going on now.
        if ((e.buttons & 1) === 0) {
          start.current = null;
          setBox(null);
          return;
        }
        setBox(dragBox(start.current, at(e), 0));
      }}
      onPointerUp={(e) => start.current && finish(dragBox(start.current, at(e)))}
      onPointerCancel={() => start.current && finish(null)}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="picker-hint">
        Drag a box around the text to read · Esc to cancel
        <br />
        Keep the page still while it's read: the highlight stops if it scrolls or moves
      </div>
      {box && <div className="picker-box" style={{ left: box.x, top: box.y, width: box.width, height: box.height }} />}
    </div>
  );
}

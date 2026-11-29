import { listen } from "@tauri-apps/api/event";
import { useEffect, useRef, useState } from "react";
import { commands, logDetail, message } from "../tauri";
import { NO_MARKS, onEnd, onReading, onWord, type TryEnd, type TryMarks, type TryReading, type TryWord } from "./tryIt";

/** What Try it marks on its sentence for a reading of Voisynk's own window (tryIt.ts). Every reading gets an answer,
 * also while another step shows (`active` false: not found), so the panel never waits for one. A found reading takes
 * the page's selection away, so its blue doesn't mix with the mark. */
export function useTryIt(active: boolean): TryMarks {
  const [marks, setMarks] = useState<TryMarks>(NO_MARKS);
  // Read by the listeners, which are set up once.
  const latest = useRef({ active, marks });
  latest.current.active = active;
  const update = (next: TryMarks) => {
    latest.current.marks = next;
    setMarks(next);
  };

  useEffect(() => {
    const stops = [
      listen<TryReading>("try-reading", ({ payload }) => {
        const next = onReading(payload, latest.current.active);
        update(next);
        const found = next.session !== null;
        if (found) window.getSelection()?.removeAllRanges();
        void commands.tryItAnswer(payload.session, found).catch((err) => logDetail(`Couldn't answer for Try it: ${message(err)}`));
      }),
      listen<TryWord>("try-word", ({ payload }) => update(onWord(latest.current.marks, payload))),
      listen<TryEnd>("try-end", ({ payload }) => update(onEnd(latest.current.marks, payload))),
    ];
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten());
    };
  }, []);

  // Leaving the Try it step mid-reading: nothing shows the marks any more, so the reading is answered "not found" after
  // all, and the panel opens in full.
  useEffect(() => {
    const { marks } = latest.current;
    if (active || marks.session === null) return;
    void commands.tryItAnswer(marks.session, false).catch((err) => logDetail(`Couldn't answer for Try it: ${message(err)}`));
    update(NO_MARKS);
  }, [active]);

  return marks;
}

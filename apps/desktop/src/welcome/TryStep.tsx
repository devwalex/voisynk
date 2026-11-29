import { useLayoutEffect, useRef, useState } from "react";
import { inText, lines, rangeIn, sentenceMark, trimmed, wordMark, type Box } from "../reading/marks";
import type { EngineStatus, HighlightSettings } from "../tauri";
import { Icon } from "../ui/Icon";
import { shortcutLabel } from "../settings/accelerator";
import { Keys } from "../ui/Keys";
import { SAMPLE, type TryMarks } from "./tryIt";

/** A first reading, through the real shortcut and panel. While the voice is being set up it waits, and says Finish
 * works meanwhile; once ready it asks for the shortcut (or, when another app has its keys, says to go back and choose
 * another), and says so when a reading starts. When the voice failed or
 * stopped it says so, and points to what to do below. A reading of the sentence itself is marked on it (`marks`, in the
 * Highlight settings' style and colour), as the highlight in an app is. */
export function TryStep({
  engine,
  shortcut,
  taken,
  readings,
  highlight,
  marks,
}: {
  engine: EngineStatus;
  shortcut: string | null;
  taken: boolean;
  readings: number;
  highlight: HighlightSettings;
  marks: TryMarks;
}) {
  // Only a reading that starts after this step showed counts.
  const [before] = useState(readings);
  const ready = engine.state === "ready";
  const broken = engine.state === "failed" || engine.state === "installFailed" || engine.state === "stopped";
  const sample = useRef<HTMLParagraphElement>(null);
  const [boxes, setBoxes] = useState<{ word: Box[]; sentence: Box[] }>({ word: [], sentence: [] });
  useLayoutEffect(() => {
    const box = sample.current;
    if (!box) return;
    // Marks sit inside the sentence's border, at its padding box's corner.
    const rect = box.getBoundingClientRect();
    const origin = { left: rect.left + box.clientLeft, top: rect.top + box.clientTop };
    const place = (line: DOMRect) => inText(line, origin, { left: 0, top: 0 });
    const word = lines(rangeIn(box, marks.word && trimmed(SAMPLE, marks.word))).map(place);
    const sentence = lines(rangeIn(box, marks.sentence)).map(place);
    setBoxes({ word, sentence });
    // Keyed on the spans' ends, not the objects.
  }, [marks.word?.start, marks.word?.end, marks.sentence?.start, marks.sentence?.end]);
  return (
    <>
      <h2 id="step-title" tabIndex={-1} aria-describedby="step-count">
        Try it
      </h2>
      {ready && taken && shortcut ? (
        <p>{shortcutLabel(shortcut)} is used by another app. Go back to choose another shortcut.</p>
      ) : ready ? (
        <p>Select the sentence below, then press {shortcut ? <Keys accelerator={shortcut} /> : "your Read selection shortcut"}.</p>
      ) : broken ? (
        <p className="soft">The voice isn't working right now. What to do is below. You can finish now and try it later.</p>
      ) : (
        <p className="soft">Almost there: the voice is still being set up. This step starts by itself when it's ready.</p>
      )}
      <p className={ready ? "setup-sample" : "setup-sample waiting"} ref={sample}>
        {SAMPLE}
        {boxes.sentence.map((line, i) => {
          const style = sentenceMark(highlight, line);
          return style && <span key={i} className="text-mark" style={style} aria-hidden="true" />;
        })}
        {boxes.word.map((line, i) => (
          <span key={`word-${i}`} className="text-mark" style={wordMark(highlight, line)} aria-hidden="true" />
        ))}
      </p>
      <p className="setup-done" role="status">
        {ready && readings > before && (
          <>
            <Icon name="ok" />
            That's it. Do the same in any app.
          </>
        )}
      </p>
      {!ready && !broken && (
        <p className="setup-note">
          You can finish now and start using Voisynk: anything you ask it to read starts as soon as the voice is ready.
          The dot on Voisynk's menu bar icon goes away when it's ready.
        </p>
      )}
    </>
  );
}

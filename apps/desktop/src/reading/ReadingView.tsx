import { voiceLabel } from "@voisynk/browser";
import type { Range as TextRange } from "@voisynk/core";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";
import { IconButton } from "../ui/IconButton";
import { Pill } from "../ui/Pill";
import { EngineActions } from "./EngineActions";
import { engineActions, reportFor, startingAgain, statusLine } from "./statusLine";
import { DEFAULT_HIGHLIGHT, inText, sentenceMark, trimmed, wordMark, type Box } from "./marks";
import { caretAt, clickedOffset, wordAround } from "./text";
import type { Reading } from "./useReading";

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
/** A wait shows only the ring on play; words join it after this long. */
const SLOW_AFTER_MS = 3000;

/** `range` of the text node in `box`, as the page's Range, or null. Never throws. */
function rangeIn(box: HTMLElement | null, range: TextRange | null): Range | null {
  const node = box?.firstChild;
  if (!range || !(node instanceof Text) || range.end > node.length) return null;
  const dom = new Range();
  dom.setStart(node, range.start);
  dom.setEnd(node, range.end);
  return dom;
}

/** Where each line of the word (one, unless a long word breaks) and of its sentence are, in the text's coordinates
 * (marks.ts draws them). */
interface Marks {
  word: Box[];
  sentence: Box[];
}

/** The boxes of `range`'s lines, without the empty ones a line break leaves. */
function lines(range: Range | null): DOMRect[] {
  return range ? Array.from(range.getClientRects()).filter((rect) => rect.width > 0) : [];
}

/** Whether `waiting` has held for `ms` without a break. */
function useSlow(waiting: boolean, ms: number): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(timer);
  }, [waiting, ms]);
  return slow;
}

/**
 * The text being read, with the moving highlight, click-to-seek, the controls and a status line. `compact` (the
 * panel's bar, while the word is highlighted in the app) keeps previous/next, play/pause, speed and voice, and the
 * status line only for a problem.
 */
export function ReadingView({
  reading,
  maxTextHeight,
  compact = false,
}: {
  reading: Reading;
  maxTextHeight?: number;
  compact?: boolean;
}) {
  const { reader, state, settings, voices, engine } = reading;
  const textBox = useRef<HTMLDivElement>(null);
  const [clicked, setClicked] = useState<TextRange | null>(null);
  const [marks, setMarks] = useState<Marks>({ word: [], sentence: [] });
  const highlight = settings?.highlight ?? DEFAULT_HIGHLIGHT;
  const source = state.document?.speakable.source ?? reading.pending ?? "";
  // Speech is on its way: the engine is starting (or being set up) with text to read, the first words are being made, or the
  // reading moved ahead of what's ready.
  const startingUp = (engine.state === "starting" || engine.state === "installing") && reading.pending !== null;
  // The voice stopped and is starting again (by itself, or Restart pressed): the line says so, and play shows the ring.
  const healing = startingAgain(reading);
  const waiting = startingUp || healing || state.status === "loading" || state.status === "buffering";
  const slow = useSlow(waiting, SLOW_AFTER_MS);

  useEffect(() => setClicked(null), [state.document]);
  useEffect(() => {
    if (state.currentWord) setClicked(null);
    const box = textBox.current;
    if (!box) return;
    // A clicked word shows as the current word while its audio is on its way, so the click visibly landed.
    const spoken = state.currentWord?.source ?? (state.status === "buffering" ? clicked : null);
    const word = lines(rangeIn(box, spoken && trimmed(source, spoken)));
    const sentence = lines(rangeIn(box, state.currentSentence?.source ?? null));
    // Marks are laid behind the text in its own coordinates, so they scroll with it.
    const origin = box.getBoundingClientRect();
    const place = (rect: DOMRect) => inText(rect, origin, { left: box.scrollLeft, top: box.scrollTop });
    setMarks({ word: word.map(place), sentence: sentence.map(place) });
    // Keep the current word in view.
    const first = word[0];
    if (first && (first.top < origin.top || first.bottom > origin.bottom)) box.scrollTop += first.top - origin.top - origin.height / 3;
  }, [state, clicked]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey || target.closest("select, input, textarea")) return;
      if (event.key === " " && !target.closest("button")) {
        event.preventDefault();
        togglePlay();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        reader.previousSentence();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        reader.nextSentence();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  function togglePlay() {
    const status = reader.getState().status;
    if (status === "playing" || status === "buffering") reader.pause();
    else reading.play();
  }

  function onTextClick(event: React.MouseEvent) {
    if (window.getSelection()?.isCollapsed === false) return; // finishing a text selection, not a click
    const document_ = reader.getState().document;
    if (!document_ || reader.getState().status === "loading") return;
    const caret = caretAt(document, event.clientX, event.clientY);
    if (!caret || caret.node !== textBox.current?.firstChild) return;
    const at = clickedOffset(document_.speakable.source, caret.offset);
    const word = wordAround(document_.speakable.source, at);
    setClicked(word);
    reading.readFrom(word?.start ?? at);
  }

  const status = statusLine(reading, slow);
  const playing = state.status === "playing" || state.status === "buffering";
  const engineDown = engine.state === "failed" || engine.state === "stopped" || engine.state === "installFailed" || engine.state === "waitingForInternet";
  const problem = engineDown || (!healing && (reading.error !== null || state.error !== null));
  return (
    <div className={`reading${compact ? " compact" : ""}`}>
      <div className="reading-text" ref={textBox} style={{ maxHeight: maxTextHeight }} hidden={compact} onClick={onTextClick}>
        {source}
        {marks.sentence.map((line, i) => {
          const style = sentenceMark(highlight, line);
          return style && <span key={i} className="text-mark" style={style} aria-hidden="true" />;
        })}
        {marks.word.map((line, i) => (
          <span key={`word-${i}`} className="text-mark" style={wordMark(highlight, line)} aria-hidden="true" />
        ))}
      </div>
      {/* Always there (empty when all is well), so a screen reader announces what appears in it. */}
      <div role="status">
        {status && (!compact || problem || healing) && (
          <p className={`reading-status${problem ? " problem" : ""}`}>
            {problem && <Icon name="warning" />}
            {/* The words and the buttons wrap beside the icon, which stays by the first line. */}
            <span className="reading-status-text">
              {status}
              <EngineActions actions={engineActions(reading)} problem={reportFor(reading)} />
            </span>
          </p>
        )}
      </div>
      <div className="reading-controls">
        <IconButton icon="previous" label="Previous sentence" shortcut="←" onClick={() => reader.previousSentence()} />
        <IconButton
          icon={playing ? "pause" : "play"}
          label={playing ? "Pause" : "Play"}
          shortcut="Space"
          aria-busy={waiting}
          className={`play${waiting ? " waiting" : ""}`}
          onClick={togglePlay}
        />
        <IconButton icon="next" label="Next sentence" shortcut="→" onClick={() => reader.nextSentence()} />
        <IconButton icon="stop" label="Stop" hidden={compact} onClick={() => reader.stop()} />
        <Pill aria-label="Speed" className="speed" value={state.speed} onChange={(e) => reading.setSpeed(Number(e.target.value))}>
          {SPEEDS.map((speed) => (
            <option key={speed} value={speed}>
              {speed}×
            </option>
          ))}
        </Pill>
        {/* An icon, so the bar stays small and still shows the voice can be changed; its name is in the tooltip. */}
        <Pill
          icon="voice"
          aria-label="Voice"
          title={settings ? `Voice: ${voiceLabel(settings.voice)}` : "Voice"}
          value={settings?.voice ?? ""}
          onChange={(e) => reading.setVoice(e.target.value)}
        >
          {voices.map((voice) => (
            <option key={voice} value={voice}>
              {voiceLabel(voice)}
            </option>
          ))}
        </Pill>
      </div>
    </div>
  );
}

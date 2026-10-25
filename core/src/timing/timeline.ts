import { placeWords } from "./place";
import { sentenceBoundaries } from "../text/sentences";
import type { SpeakableText } from "../text/speakable/types";
import type { SpeechTiming, Timeline } from "./types";

/**
 * Place a speech engine's timed words on the speakable text and the source text,
 * and find where sentences start. Throws if the speech was made from different text.
 */
export function buildTimeline(speakable: SpeakableText, timing: SpeechTiming): Timeline {
  const text = speakable.speakable;
  return { speakable, ...placeWords(speakable, sentenceBoundaries(text), 0, text.length, timing) };
}

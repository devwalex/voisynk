import { firstNot } from "../search";
import { sentenceStartsAt } from "../text/sentences";
import { toSourceWords } from "../text/speakable/map";
import type { Segment, SpeakableText } from "../text/speakable/types";
import { mapWords } from "./align";
import type { SpeechTiming, TimelineWord } from "./types";
import type { MappedWord, Range } from "../words";

/** One piece's words, placed on the whole text. */
export interface PlacedWords {
  words: TimelineWord[];
  /** Indices into `words` where sentences start, ascending; [0] is 0 when there are words. */
  sentenceStarts: number[];
}

function range(word: MappedWord): Range | null {
  return word.charStart < 0 ? null : { start: word.charStart, end: word.charEnd };
}

/** The segments whose spoken text overlaps [start, end), found by binary search. */
function overlapping(segments: readonly Segment[], start: number, end: number): Segment[] {
  const from = firstNot(segments, (s) => s.spokenEnd <= start);
  const to = firstNot(segments, (s) => s.spokenStart < end);
  return segments.slice(from, to);
}

/**
 * Place the timed words an engine spoke for speakable text [start, end) on the whole speakable and
 * source text, and find where its sentences start. Only the piece's own text, segments and boundaries
 * are consulted, so the work grows with the piece, not the text. Word times are left as they are.
 * `boundaries` come from `sentenceBoundaries(speakable.speakable)`. Throws if the speech was made
 * from different text.
 */
export function placeWords(
  speakable: SpeakableText,
  boundaries: readonly number[],
  start: number,
  end: number,
  timing: SpeechTiming,
): PlacedWords {
  const slice = speakable.speakable.slice(start, end);
  const text = slice.trim();
  // Engines may trim their input; trimming doesn't move word offsets.
  if (timing.text.trim() !== text) {
    throw new Error("Speech timing was generated from different text than this speakable text.");
  }
  const shift = start + slice.length - slice.trimStart().length;
  const spoken = mapWords(text, timing.words).map((word) =>
    word.charStart < 0 ? word : { ...word, charStart: word.charStart + shift, charEnd: word.charEnd + shift },
  );
  const local = { ...speakable, segments: overlapping(speakable.segments, start, end) };
  const placed = toSourceWords(local, spoken).words;
  // A boundary at `start` counts: when the piece's first word can't be placed, the first placed word starts a sentence.
  const own = boundaries.slice(firstNot(boundaries, (b) => b < start), firstNot(boundaries, (b) => b < end));
  return {
    words: timing.words.map((word, i) => ({
      text: word.text,
      start: word.start,
      end: word.end,
      spoken: range(spoken[i]),
      source: range(placed[i]),
    })),
    sentenceStarts: sentenceStartsAt(own, spoken),
  };
}

import type { MappedWord } from "./types";

const REGIONS: Readonly<Record<string, string>> = { a: "US", b: "UK" };
const GENDERS: Readonly<Record<string, string>> = { f: "female", m: "male" };

/** "bm_george" → "George (UK, male)"; ids that don't follow Kokoro's English pattern come back unchanged. */
export function voiceLabel(id: string): string {
  const match = /^([ab])([fm])_(\w+)$/.exec(id);
  if (!match) return id;
  const [, region, gender, name] = match;
  return `${name[0].toUpperCase()}${name.slice(1)} (${REGIONS[region]}, ${GENDERS[gender]})`;
}

/**
 * Index of the first word at or after speakable offset `offset`, or -1 if there is none.
 * Unmapped words are skipped. Used to keep the reading position when switching voices,
 * since every voice speaks the same speakable text.
 */
export function wordAtSpoken(words: readonly MappedWord[], offset: number): number {
  return words.findIndex((word) => word.charStart >= 0 && word.charStart >= offset);
}

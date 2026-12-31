// Gives each word on the page the time Voisynk's voice says it (spec §5.3).

export interface Spoken { text: string; start: number; end: number }
export interface Timed { index: number; start: number; end: number } // index: the page word's position

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "");
const LOOKAHEAD = 3; // spoken pieces to skip, at most, to find a page word again

/** Spoken pieces from `from` joined until they spell `want`, or null. */
function spell(want: string, spoken: Spoken[], from: number): { next: number; start: number; end: number } | null {
  let got = "";
  for (let k = from; k < spoken.length && got.length < want.length; k++) {
    got += norm(spoken[k].text);
    if (got === want) return { next: k + 1, start: spoken[from].start, end: spoken[k].end };
  }
  return null;
}

export function alignWords(page: string[], spoken: Spoken[]): Timed[] {
  const out: Timed[] = [];
  let j = 0;
  page.forEach((word, index) => {
    const want = norm(word);
    if (!want) return;
    for (let from = j; from < Math.min(spoken.length, j + LOOKAHEAD + 1); from++) {
      const hit = spell(want, spoken, from);
      if (hit) { out.push({ index, start: hit.start, end: hit.end }); j = hit.next; return; }
    }
  });
  return out;
}

/** The page word spoken at `time` seconds, or -1. */
export function wordAt(timed: Timed[], time: number): number {
  for (const t of timed) if (time >= t.start && time < t.end) return t.index;
  return -1;
}

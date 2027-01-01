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
    if (!want.startsWith(got)) return null;
    if (got === want) return { next: k + 1, start: spoken[from].start, end: spoken[k].end };
  }
  return null;
}

export function alignWords(page: string[], rawSpoken: Spoken[]): Timed[] {
  const spoken = rawSpoken.filter((t) => norm(t.text));
  const wants = page.map(norm);
  const out: Timed[] = [];
  let j = 0;
  page.forEach((_, index) => {
    const want = wants[index];
    if (!want) return;
    const here = spell(want, spoken, j);
    if (here) { out.push({ index, start: here.start, end: here.end }); j = here.next; return; }
    const nextWant = wants.slice(index + 1).find(Boolean);
    if (nextWant && spell(nextWant, spoken, j)) return; // the voice skipped this word; keep our place
    for (let from = j + 1; from < Math.min(spoken.length, j + LOOKAHEAD + 1); from++) {
      const hit = spell(want, spoken, from);
      if (hit) { out.push({ index, start: hit.start, end: hit.end }); j = hit.next; return; }
    }
  });
  return out;
}

/**
 * The page word being spoken at `time` seconds: the last word that has started, held through the
 * gaps between words (the voice's timings leave one at every space), or -1 before the first word
 * and from the last word's end on.
 */
export function wordAt(timed: Timed[], time: number): number {
  if (!timed.length || time < timed[0].start || time >= timed[timed.length - 1].end) return -1;
  let found = -1;
  for (const t of timed) { if (t.start <= time) found = t.index; else break; }
  return found;
}

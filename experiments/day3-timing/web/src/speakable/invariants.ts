import type { SpeakableText } from "./types";

/** Describe the first broken invariant of `st`, or return null if it is well-formed. */
export function findViolation(st: SpeakableText): string | null {
  const covered = new Array<boolean>(st.speakable.length).fill(false);
  let prev: SpeakableText["segments"][number] | null = null;

  for (const s of st.segments) {
    const where = `segment ${JSON.stringify(s)}`;
    if (s.sourceStart >= s.sourceEnd || s.spokenStart >= s.spokenEnd) return `empty ${where}`;
    if (s.sourceEnd > st.source.length || s.spokenEnd > st.speakable.length) return `out of bounds ${where}`;
    if (prev && (s.sourceStart < prev.sourceEnd || s.spokenStart < prev.spokenEnd)) {
      return `out of order or overlapping ${where}`;
    }
    const spoken = st.speakable.slice(s.spokenStart, s.spokenEnd);
    if (s.kind === "verbatim" && spoken !== st.source.slice(s.sourceStart, s.sourceEnd)) {
      return `verbatim text differs in ${where}`;
    }
    if (s.kind === "piece" && !spoken.trim()) return `blank piece ${where}`;
    for (let i = s.spokenStart; i < s.spokenEnd; i++) covered[i] = true;
    prev = s;
  }

  for (let i = 0; i < st.speakable.length; i++) {
    if (!covered[i] && st.speakable[i] !== " ") return `uncovered character ${JSON.stringify(st.speakable[i])} at ${i}`;
  }
  return null;
}

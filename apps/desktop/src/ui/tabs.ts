/** The tab ←, →, Home or End moves to from `current` (round at either end); null for other keys. */
export function nextTab<T>(ids: readonly T[], current: T, key: string): T | null {
  if (key === "Home") return ids[0];
  if (key === "End") return ids[ids.length - 1];
  const step = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  const at = ids.indexOf(current);
  if (step === 0 || at < 0) return null;
  return ids[(at + step + ids.length) % ids.length];
}

/** A thin bar: `value` of `max` when they're known, else turning. `valueText` is what a screen reader says for it. */
export function Progress({ label, value, max, valueText }: { label: string; value?: number; max?: number; valueText?: string }) {
  const known = value !== undefined && max !== undefined && max > 0;
  const ratio = known && Number.isFinite(value / max) ? Math.max(0, Math.min(1, value / max)) : 0;
  return (
    <div
      className={known ? "progress" : "progress turning"}
      role="progressbar"
      aria-label={label}
      aria-valuemin={known ? 0 : undefined}
      aria-valuemax={known ? max : undefined}
      aria-valuenow={known ? Math.max(0, Math.min(max, Number.isFinite(value) ? value : 0)) : undefined}
      aria-valuetext={valueText}
    >
      <span style={known ? { width: `${ratio * 100}%` } : undefined} />
    </div>
  );
}

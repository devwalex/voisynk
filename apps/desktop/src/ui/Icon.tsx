// The only place Lucide's icons are imported: each by name, so only these are bundled.
import {
  AudioLines,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Lock,
  ScanText,
  ShieldCheck,
  TextCursorInput,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  alert: CircleAlert,
  chevron: ChevronRight,
  lock: Lock,
  ok: CircleCheck,
  pick: ScanText,
  private: ShieldCheck,
  select: TextCursorInput,
  voice: AudioLines,
  warning: TriangleAlert,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** An icon, sized by the text around it (1em) and coloured by CSS; screen readers skip it, so it's never the only sign. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const Shape = ICONS[name];
  return <Shape className={className ? `icon ${className}` : "icon"} aria-hidden="true" focusable="false" />;
}

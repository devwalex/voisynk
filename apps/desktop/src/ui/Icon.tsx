// The only place Lucide's icons are imported: each by name, so only these are bundled.
import {
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Highlighter,
  Lock,
  Pencil,
  RefreshCw,
  RotateCcw,
  ScanText,
  Settings,
  ShieldCheck,
  TextCursorInput,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  alert: CircleAlert,
  check: Check,
  chevron: ChevronRight,
  chevronDown: ChevronDown,
  highlight: Highlighter,
  lock: Lock,
  ok: CircleCheck,
  pencil: Pencil,
  pick: ScanText,
  private: ShieldCheck,
  reset: RotateCcw,
  select: TextCursorInput,
  settings: Settings,
  updates: RefreshCw,
  voice: AudioLines,
  warning: TriangleAlert,
} satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** An icon, sized by the text around it (1em) and coloured by CSS; screen readers skip it, so it's never the only sign. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  const Shape = ICONS[name];
  return <Shape className={className ? `icon ${className}` : "icon"} aria-hidden="true" focusable="false" />;
}

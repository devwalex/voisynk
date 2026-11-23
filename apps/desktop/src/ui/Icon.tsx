// The only place Lucide's icons are imported: each by name, so only these are bundled.
import {
  AppWindow,
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Hand,
  Highlighter,
  Info,
  Lock,
  Maximize2,
  Minimize2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  ScanText,
  Settings,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Square,
  TextCursorInput,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";

const ICONS = {
  alert: CircleAlert,
  app: AppWindow,
  check: Check,
  chevron: ChevronRight,
  chevronDown: ChevronDown,
  close: X,
  expand: Maximize2,
  highlight: Highlighter,
  info: Info,
  lock: Lock,
  next: SkipForward,
  ok: CircleCheck,
  pause: Pause,
  pencil: Pencil,
  pick: ScanText,
  play: Play,
  previous: SkipBack,
  private: ShieldCheck,
  reset: RotateCcw,
  select: TextCursorInput,
  settings: Settings,
  shrink: Minimize2,
  still: Hand,
  stop: Square,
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

import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export type Tone = "ok" | "busy" | "warn" | "problem";

const ICON: Record<Tone, IconName> = { ok: "ok", busy: "voice", warn: "alert", problem: "alert" };

/** An icon and words together ("Allowed", "Voice ready"), so colour is never the only sign. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`status ${tone}`}>
      <Icon name={ICON[tone]} />
      {children}
    </span>
  );
}

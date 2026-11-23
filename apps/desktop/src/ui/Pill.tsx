import type { SelectHTMLAttributes } from "react";
import { Icon } from "./Icon";

/** A <select> drawn as a rounded pill with a chevron. Still a real select, so its menu and keys are macOS's own. */
export function Pill({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={className ? `pill ${className}` : "pill"}>
      <select {...rest}>{children}</select>
      <Icon name="chevronDown" />
    </span>
  );
}

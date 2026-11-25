import type { ButtonHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";

type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "title" | "aria-label"> & {
  icon: IconName;
  /** What it does, for screen readers and the tooltip. */
  label: string;
  /** Its key, shown in the tooltip after the label ("Close (Esc)"). */
  shortcut?: string;
};

/** A button that is only an icon: named by `label`, never a submit button. */
export function IconButton({ icon, label, shortcut, className, ...rest }: Props) {
  return (
    <button
      {...rest}
      type="button"
      className={className ? `icon-button ${className}` : "icon-button"}
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
    >
      <Icon name={icon} />
    </button>
  );
}

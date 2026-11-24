import type { SelectHTMLAttributes } from "react";
import { Icon, type IconName } from "./Icon";

type Props = SelectHTMLAttributes<HTMLSelectElement> & {
  /** Shows this icon in place of the chosen option (say what's chosen in `title`): the select lies over it, unseen. */
  icon?: IconName;
};

/** A <select> drawn as a rounded pill with a chevron. Still a real select, so its menu and keys are macOS's own. */
export function Pill({ icon, className, children, ...rest }: Props) {
  const classes = ["pill", icon && "icon-pill", className].filter(Boolean).join(" ");
  return (
    <span className={classes}>
      {icon && <Icon name={icon} />}
      <select {...rest}>{children}</select>
      <Icon name="chevronDown" className="chevron" />
    </span>
  );
}

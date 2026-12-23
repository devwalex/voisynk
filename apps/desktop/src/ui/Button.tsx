import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "plain" | "link" | "danger";

/** A button: the blue main one, a red one for what can't be undone, a plain one, or one that looks like a link. Never a submit button. */
export function Button({ variant = "plain", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button {...rest} type="button" className={className ? `button ${variant} ${className}` : `button ${variant}`} />;
}

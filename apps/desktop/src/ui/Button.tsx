import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "plain" | "link";

/** A button: the blue main one, a plain one, or one that looks like a link. Never a submit button. */
export function Button({ variant = "plain", className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...rest} className={className ? `button ${variant} ${className}` : `button ${variant}`} />;
}

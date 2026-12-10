import type { ComponentProps, ReactNode } from "react";

import { Input, type InputProps } from "../t3code/components/ui/input";
import { cn } from "../t3code/lib/utils";

/**
 * Wrapped's own controls, in the chapter's colours rather than the app's. Their look lives in
 * wrapped.css (`[data-wrapped-button]`, `[data-wrapped-field]`) and reads the nearest `--w-*` palette.
 */
export function WrappedButton({
  look = "primary",
  size = "lg",
  className,
  type = "button",
  ...props
}: ComponentProps<"button"> & {
  readonly look?: "primary" | "quiet" | "round";
  readonly size?: "lg" | "md";
}) {
  return (
    <button
      type={type}
      data-wrapped-button={look}
      data-size={size}
      className={className}
      {...props}
    />
  );
}

/** An icon that leans the way the button goes when hovered, like an arrow toward what comes next. */
export function WrappedNudge({ children }: { readonly children: ReactNode }) {
  return <span data-wrapped-nudge="">{children}</span>;
}

/** The pairing field: a dark inset pill whose rim turns to the accent while focused. */
export function WrappedField({ className, ...props }: Omit<InputProps, "unstyled">) {
  return (
    <span data-wrapped-field="" className={cn("flex", className)}>
      <Input unstyled {...props} />
    </span>
  );
}

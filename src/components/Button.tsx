import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { KEY_BASE, KEY_GHOST, KEY_NEUTRAL, KEY_PRIMARY } from "./buttonStyles";

type Variant = "primary" | "secondary" | "ghost";

/** Keycaps (see buttonStyles.ts). */
const VARIANTS: Record<Variant, string> = {
  primary: KEY_PRIMARY,
  secondary: KEY_NEUTRAL,
  ghost: KEY_GHOST,
};

interface ButtonProps extends ComponentProps<"button"> {
  variant?: Variant;
  size?: "sm" | "md";
}

export function Button({ variant = "secondary", size = "md", className, type = "button", ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap",
        KEY_BASE,
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-9 px-3.5 text-[0.8125rem]",
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}

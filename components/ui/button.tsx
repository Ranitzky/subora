import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

export function buttonStyles({
  variant = "primary",
  size = "md"
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  const base =
    "inline-flex items-center justify-center rounded-2xl font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-50";
  const variants: Record<ButtonVariant, string> = {
    primary:
      "bg-primary-gradient text-on-primary shadow-float hover:opacity-95 active:translate-y-px",
    secondary:
      "bg-surface-container-low text-on-surface hover:bg-surface-container-high",
    ghost: "bg-transparent text-on-surface-variant hover:bg-surface-container-low",
    danger: "bg-error text-on-error hover:opacity-90"
  };
  const sizes: Record<ButtonSize, string> = {
    sm: "gap-2 px-3 py-2 text-sm",
    md: "gap-2 px-4 py-3 text-sm",
    lg: "gap-2.5 px-5 py-4 text-base"
  };

  return cn(base, variants[variant], sizes[size]);
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
};

export function Button({
  className,
  size = "md",
  type = "button",
  variant = "primary",
  ...props
}: ButtonProps) {
  return <button className={cn(buttonStyles({ variant, size }), className)} type={type} {...props} />;
}

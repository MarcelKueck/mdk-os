import type { ComponentProps, ReactNode } from "react";
import { Link } from "@/i18n/navigation";

/**
 * Pill button from the website, tightened for a tool. "accent" is the red
 * variant: reserved for the running timer and the one primary action per
 * screen.
 */
type Variant = "primary" | "secondary" | "ghost" | "accent";
type Size = "sm" | "md" | "lg";

const base =
  "group inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold tracking-tight transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-50";

const variants: Record<Variant, string> = {
  primary: "bg-button-bg text-button-text hover:bg-white disabled:hover:bg-button-bg",
  secondary:
    "border border-border-strong text-text-primary hover:border-text-primary hover:bg-text-primary hover:text-button-text disabled:hover:border-border-strong disabled:hover:bg-transparent disabled:hover:text-text-primary",
  ghost: "text-text-secondary hover:text-text-primary",
  accent: "bg-accent text-white hover:bg-accent-hover disabled:hover:bg-accent",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3.5 text-[0.8125rem]",
  md: "h-10 px-5 text-sm",
  lg: "h-12 px-6 text-[0.9375rem]",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  className = "",
}: { variant?: Variant; size?: Size; className?: string } = {}) {
  const ghostPadding = variant === "ghost" ? "px-2" : "";
  return `${base} ${variants[variant]} ${sizes[size]} ${ghostPadding} ${className}`;
}

type CommonProps = {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
};

type ButtonProps = CommonProps & Omit<ComponentProps<"button">, "className" | "children">;

export function Button({ variant, size, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button type={type} className={buttonClasses({ variant, size, className })} {...rest}>
      {children}
    </button>
  );
}

type ButtonLinkProps = CommonProps & Omit<ComponentProps<typeof Link>, "className" | "children">;

export function ButtonLink({ variant, size, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={buttonClasses({ variant, size, className })} {...rest}>
      {children}
    </Link>
  );
}

/** Round icon-only button. Always give it an aria-label. */
export function IconButton({
  className = "",
  children,
  type = "button",
  ...rest
}: Omit<ComponentProps<"button">, "children"> & { children: ReactNode; "aria-label": string }) {
  return (
    <button
      type={type}
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-text-secondary transition-colors hover:bg-bg-elevated hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

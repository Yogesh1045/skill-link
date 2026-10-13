import { forwardRef, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Zap } from "lucide-react";

/* ------------------------------------------------------------------ */
/* Shared building blocks for the auth surface.                        */
/*                                                                     */
/* These used to be a light-themed island — the one screen that did not */
/* look like the rest of the app. They now read straight from the same  */
/* CSS variables the marketplace uses, so the sign-in screen and the    */
/* home screen cannot drift apart: retheme index.css and both follow.   */
/* ------------------------------------------------------------------ */

export const AUTH = {
  bg: "hsl(var(--background))",
  card: "hsl(var(--surface-1))",
  text: "hsl(var(--foreground))",
  text2: "hsl(var(--muted-foreground))",
  primary: "hsl(var(--primary))",
  input: "hsl(var(--input))",
  border: "hsl(var(--border))",
} as const;

export function AuthShell({
  children,
  wide = false,
}: {
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    /*
     * No background of its own. The body already paints the aurora wash every
     * other screen sits on, and covering it here is exactly what made this
     * surface feel like a different app; z-10 lifts the content above it.
     */
    <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className={wide ? "w-full max-w-2xl" : "w-full max-w-md"}
      >
        {/* Brand */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div
            className="glow-primary mb-3 flex h-14 w-14 items-center justify-center rounded-2xl"
            style={{ background: "var(--gradient-brand)" }}
          >
            <Zap
              className="h-7 w-7"
              style={{ color: "hsl(var(--primary-foreground))" }}
              fill="currentColor"
            />
          </div>
          <h1 className="text-gradient font-display text-3xl font-extrabold tracking-tight">
            SKILL LINK
          </h1>
          <p className="text-sm" style={{ color: AUTH.text2 }}>
            Work happening within 3 km of you
          </p>
        </div>

        {/* Card */}
        <div
          className="glass rounded-[20px] p-6 sm:p-8"
          style={{ boxShadow: "0 24px 60px -28px hsl(225 40% 2% / 0.95)" }}
        >
          {children}
        </div>

        {/* Consent footer */}
        <p
          className="mx-auto mt-6 max-w-sm text-center text-xs leading-relaxed"
          style={{ color: AUTH.text2 }}
        >
          By continuing you agree to our Terms &amp; the DPDP Act 2023 consent.
        </p>
      </motion.div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Primitives styled to the auth palette                               */
/* ------------------------------------------------------------------ */

export function AuthLabel({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-semibold"
      style={{ color: AUTH.text }}
    >
      {children}
    </label>
  );
}

export const AuthInput = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className = "", style, ...props }, ref) => (
    <input
      ref={ref}
      {...props}
      className={`w-full rounded-2xl px-4 py-3.5 text-base outline-none transition-all placeholder:text-muted-foreground/60 focus:ring-2 ${className}`}
      style={{
        background: AUTH.input,
        color: AUTH.text,
        border: "1px solid hsl(var(--border))",
        // @ts-expect-error — custom property for the focus ring colour
        "--tw-ring-color": `${AUTH.primary}40`,
        ...style,
      }}
    />
  ),
);
AuthInput.displayName = "AuthInput";

export function AuthTextarea({
  className = "",
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={`w-full resize-none rounded-2xl px-4 py-3.5 text-base outline-none transition-all placeholder:text-muted-foreground/60 focus:ring-2 ${className}`}
      style={{
        background: AUTH.input,
        color: AUTH.text,
        border: "1px solid hsl(var(--border))",
        // @ts-expect-error — custom property for the focus ring colour
        "--tw-ring-color": `${AUTH.primary}40`,
      }}
    />
  );
}

export function AuthButton({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" }) {
  const isPrimary = variant === "primary";
  return (
    <button
      {...props}
      className={
        "btn-sheen w-full rounded-2xl px-5 py-4 text-base font-bold transition-all duration-200 ease-out " +
        "hover:-translate-y-0.5 active:scale-[0.985] " +
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 " +
        className
      }
      style={
        isPrimary
          ? {
              background: "var(--gradient-brand)",
              color: "hsl(var(--primary-foreground))",
              boxShadow: props.disabled ? "none" : "0 14px 30px -12px hsl(var(--primary) / 0.6)",
            }
          : { background: "transparent", color: AUTH.primary }
      }
    >
      {children}
    </button>
  );
}

export function AuthLink({
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className="text-sm font-semibold underline-offset-4 transition-colors hover:underline disabled:opacity-45 disabled:hover:no-underline"
      style={{ color: AUTH.primary }}
    >
      {children}
    </button>
  );
}

export function FieldError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="mt-1.5 text-sm font-medium text-destructive">{children}</p>;
}

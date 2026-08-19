import { forwardRef, type ReactNode } from "react";
import { motion } from "framer-motion";
import { Zap } from "lucide-react";

/* ------------------------------------------------------------------ */
/* Shared building blocks for the auth surface.                        */
/* This surface is deliberately light (#FAFBFC) — it is the only part   */
/* of the app that does not use the dark marketplace theme.            */
/* ------------------------------------------------------------------ */

export const AUTH = {
  bg: "#FAFBFC",
  card: "#FFFFFF",
  text: "#0F172A",
  text2: "#475569",
  primary: "#4F46E5",
  input: "#F1F5F9",
  border: "#E2E8F0",
} as const;

export function AuthShell({
  children,
  wide = false,
}: {
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    // z-10 keeps this above the dark theme's fixed aurora wash on <body>.
    <div
      className="relative z-10 flex min-h-screen flex-col items-center justify-center px-4 py-8"
      style={{ background: AUTH.bg }}
    >
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className={wide ? "w-full max-w-2xl" : "w-full max-w-md"}
      >
        {/* Brand */}
        <div className="mb-6 flex flex-col items-center text-center">
          <div
            className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg"
            style={{ background: AUTH.primary, boxShadow: "0 10px 30px -8px rgba(79,70,229,0.5)" }}
          >
            <Zap className="h-7 w-7 text-white" fill="currentColor" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight" style={{ color: AUTH.text }}>
            SKILL LINK
          </h1>
          <p className="text-sm" style={{ color: AUTH.text2 }}>
            Work happening within 3 km of you
          </p>
        </div>

        {/* Card */}
        <div
          className="rounded-[20px] p-6 sm:p-8"
          style={{
            background: AUTH.card,
            boxShadow: "0 4px 24px -4px rgba(15,23,42,0.08), 0 1px 3px rgba(15,23,42,0.04)",
            border: `1px solid ${AUTH.border}`,
          }}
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
      className={`w-full rounded-2xl px-4 py-3.5 text-base outline-none transition-all placeholder:text-slate-400 focus:ring-2 ${className}`}
      style={{
        background: AUTH.input,
        color: AUTH.text,
        border: "1px solid transparent",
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
      className={`w-full resize-none rounded-2xl px-4 py-3.5 text-base outline-none transition-all placeholder:text-slate-400 focus:ring-2 ${className}`}
      style={{
        background: AUTH.input,
        color: AUTH.text,
        border: "1px solid transparent",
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
        "w-full rounded-2xl px-5 py-4 text-base font-bold transition-all duration-200 ease-out " +
        "hover:-translate-y-0.5 active:scale-[0.985] " +
        "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 " +
        className
      }
      style={
        isPrimary
          ? {
              background: AUTH.primary,
              color: "#FFFFFF",
              boxShadow: props.disabled ? "none" : "0 10px 24px -8px rgba(79,70,229,0.55)",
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
  return <p className="mt-1.5 text-sm font-medium text-red-600">{children}</p>;
}

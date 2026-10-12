import { useEffect, useRef, useState } from "react";

/**
 * The real "Sign in with Google" button.
 *
 * Google renders this one itself, inside its own iframe, from the script loaded
 * below — that is not a stylistic preference, it is the deal: a hand-drawn
 * lookalike cannot mint an ID token, and Google's branding terms cover the
 * button's appearance. So the job here is to load the script once, hand it a
 * container and a callback, and stay out of the way.
 *
 * What comes back is a `credential`: a JWT Google signed, asserting an email
 * address. It is worth nothing until the server checks that signature, which is
 * what `POST /auth/google` does — nothing here is trusted on its own.
 */

/** Google's script defines this. Typed loosely because we touch very little. */
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: {
            client_id: string;
            callback: (response: { credential?: string }) => void;
            auto_select?: boolean;
          }) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

const SRC = "https://accounts.google.com/gsi/client";

/**
 * One script tag for the whole app, and one promise that everybody waits on.
 * React strict mode mounts this component twice in development, and two script
 * tags means Google initialises twice and the button renders empty.
 */
let loader: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (loader) return loader;

  loader = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("blocked")));
      if (window.google?.accounts?.id) resolve();
      return;
    }

    const script = document.createElement("script");
    script.src = SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("blocked"));
    document.head.appendChild(script);
  });

  return loader;
}

export default function GoogleButton({
  clientId,
  onCredential,
  disabled = false,
}: {
  clientId: string;
  onCredential: (credential: string) => void;
  disabled?: boolean;
}) {
  const holder = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);

  /**
   * The callback is held in a ref so that re-rendering this component (which
   * happens on every keystroke in the field above it) does not re-initialise
   * Google's client and blow the button away mid-click.
   */
  const latest = useRef(onCredential);
  latest.current = onCredential;

  useEffect(() => {
    let cancelled = false;

    loadGoogleScript()
      .then(() => {
        if (cancelled || !holder.current || !window.google?.accounts?.id) return;

        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response.credential) latest.current(response.credential);
          },
        });

        window.google.accounts.id.renderButton(holder.current, {
          type: "standard",
          theme: "filled_black",
          size: "large",
          shape: "pill",
          text: "continue_with",
          logo_alignment: "center",
          width: 320,
        });
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => { cancelled = true; };
  }, [clientId]);

  /**
   * Reaching Google is not a given — an offline laptop, a network that filters
   * it, or a browser extension will all end here. Saying so is better than a
   * blank gap where a button was promised, because the form above still works
   * and the person needs to know to use it.
   */
  if (failed) {
    return (
      <p className="text-center text-xs text-muted-foreground">
        Google sign-in couldn't load. Use the form above instead.
      </p>
    );
  }

  return (
    <div
      ref={holder}
      // Google's iframe ignores pointer-events from outside, so a busy form
      // dims the button rather than pretending to disable it.
      style={{ opacity: disabled ? 0.5 : 1 }}
      className="flex justify-center"
    />
  );
}

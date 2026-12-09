import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Router from "next/router";
import styles from "../styles/auth.module.css";

export default function AuthLayout({ title, subtitle, children }) {
  return (
    <main className={styles.page}>
      <Link href="/" className={styles.back} aria-label="Back to home">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
      </Link>

      <section className={styles.brand}>
        {/* Export your logo from Figma and save it as public/logo.png */}
        <img src="/images/dorothy.png" alt="Dorothy's Kitchen" className={styles.logo} />
      </section>

      <section className={styles.card}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.subtitle}>{subtitle}</p>
        {children}
      </section>

      {/* Edge adds its own eye button to password fields. Ours replaces it, so hide the built-in one. */}
      <style jsx global>{`
        input[type="password"]::-ms-reveal,
        input[type="password"]::-ms-clear {
          display: none;
        }
      `}</style>
    </main>
  );
}

// Every password field gets an eye button that shows or hides what was typed
export function Field({ label, name, type = "text", value, onChange, autoComplete }) {
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";

  return (
    <label className={styles.field} style={isPassword ? { position: "relative" } : undefined}>
      <span className={styles.fieldLabel}>{label}</span>
      <input
        className={styles.input}
        name={name}
        type={isPassword && visible ? "text" : type}
        value={value}
        onChange={onChange}
        autoComplete={autoComplete}
        required
        style={isPassword ? { paddingRight: 44 } : undefined}
      />

      {isPassword && (
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          title={visible ? "Hide password" : "Show password"}
          style={{
            position: "absolute",
            right: 10,
            top: "50%",
            transform: "translateY(-50%)",
            display: "grid",
            placeItems: "center",
            width: 30,
            height: 30,
            padding: 0,
            border: 0,
            borderRadius: 6,
            background: "transparent",
            color: "rgba(255, 255, 255, 0.8)",
            cursor: "pointer",
          }}
        >
          {visible ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
              <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
              <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
              <line x1="1" y1="1" x2="23" y2="23" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          )}
        </button>
      )}
    </label>
  );
}

const GOOGLE_SCRIPT = "https://accounts.google.com/gsi/client";

// Loads Google's sign-in script once and resolves when it is ready to use
function loadGoogleScript() {
  return new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) {
      resolve();
      return;
    }

    let script = document.querySelector(`script[src="${GOOGLE_SCRIPT}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = GOOGLE_SCRIPT;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }

    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Google script failed to load")));
  });
}

/**
 * "Log in with Google" / "Sign up with Google" button.
 * The same button works for both: a new Google email creates an account,
 * an existing one just logs in.
 *
 * Props:
 *  children  the button text
 *  onError   function(message) called when something goes wrong, e.g. setError
 */
export function GoogleButton({ children, onError }) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  const tokenClient = useRef(null);
  const onErrorRef = useRef(onError);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  // keep the latest onError without re-creating the Google client
  onErrorRef.current = onError;

  useEffect(() => {
    if (!clientId) return undefined;

    let cancelled = false;

    async function handleToken(response) {
      if (!response?.access_token) {
        setBusy(false);
        onErrorRef.current?.("Google sign-in was cancelled.");
        return;
      }

      try {
        const res = await fetch("/api/Auth/google", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ accessToken: response.access_token }),
        });
        const data = await res.json();

        if (!res.ok) {
          setBusy(false);
          onErrorRef.current?.(data.error || "Google sign-in failed.");
          return;
        }

        Router.push("/"); // same place as the normal login
      } catch {
        setBusy(false);
        onErrorRef.current?.("Network error. Please try again.");
      }
    }

    loadGoogleScript()
      .then(() => {
        if (cancelled) return;

        tokenClient.current = window.google.accounts.oauth2.initTokenClient({
          client_id: clientId,
          scope: "openid email profile",
          callback: handleToken,
          error_callback: (err) => {
            setBusy(false);
            if (err?.type === "popup_failed_to_open") {
              onErrorRef.current?.("The Google window was blocked. Please allow pop-ups and try again.");
            }
          },
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          onErrorRef.current?.("Couldn't load Google sign-in. Check your connection and try again.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [clientId]);

  function handleClick() {
    if (!clientId) {
      onError?.("Google sign-in isn't set up yet.");
      return;
    }
    if (!tokenClient.current) return;

    onError?.("");
    setBusy(true);
    tokenClient.current.requestAccessToken({ prompt: "select_account" });
  }

  return (
    <button
      type="button"
      className={styles.google}
      onClick={handleClick}
      disabled={busy || (Boolean(clientId) && !ready)}
    >
      <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#fff" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
      {busy ? "Connecting..." : children}
    </button>
  );
}
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Floating confirmation dialog (replaces the browser's window.confirm).
 * It is rendered straight into <body>, so it is always centered on the whole
 * screen, no matter which layout or container the page sits in.
 *
 * Props:
 *  open          boolean   show or hide the dialog
 *  title         string    heading, e.g. "Delete booking?"
 *  message       node      body text
 *  confirmLabel  string    text on the confirm button (default "Delete")
 *  busy          boolean   disables the buttons while the request is running
 *  onConfirm     function  called when the user confirms
 *  onCancel      function  called on Cancel, Escape, or a click outside the box
 */
export default function ConfirmModal({
  open,
  title = "Are you sure?",
  message,
  confirmLabel = "Delete",
  busy = false,
  onConfirm,
  onCancel,
}) {
  const cancelRef = useRef(null);
  const [mounted, setMounted] = useState(false);

  // document only exists in the browser, so wait until the page has mounted
  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open || !mounted) return undefined;

    // focus the safe option first, close on Escape, stop the page behind from scrolling
    cancelRef.current?.focus();
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onCancel?.();
    };
    document.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, mounted, busy, onCancel]);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      className="cm-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel?.();
      }}
    >
      <div
        className="cm-box"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cm-title"
        aria-describedby="cm-message"
      >
        <span className="cm-icon" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            <path d="M10 11v6M14 11v6" />
            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          </svg>
        </span>

        <h2 id="cm-title" className="cm-title">{title}</h2>
        <p id="cm-message" className="cm-message">{message}</p>

        <div className="cm-actions">
          <button
            type="button"
            ref={cancelRef}
            className="cm-btn cm-cancel"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="cm-btn cm-danger"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Deleting..." : confirmLabel}
          </button>
        </div>
      </div>

      <style jsx global>{`
        .cm-overlay {
          position: fixed;
          top: 0;
          left: 0;
          width: 100vw;
          height: 100vh;
          height: 100dvh;
          z-index: 2147483000;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
          box-sizing: border-box;
          background: rgba(0, 0, 0, 0.72);
          backdrop-filter: blur(3px);
          animation: cm-fade 0.15s ease-out;
        }
        .cm-box {
          width: 100%;
          max-width: 400px;
          padding: 28px 26px 22px;
          border: 1px solid #66551e;
          border-radius: 16px;
          background: #121212;
          color: #ececec;
          text-align: center;
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
          animation: cm-pop 0.18s ease-out;
          font: 14px/1.5 "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
        }
        .cm-icon {
          display: inline-grid;
          place-items: center;
          width: 52px;
          height: 52px;
          border-radius: 50%;
          background: #2a1414;
          color: #ff8b8b;
        }
        .cm-title {
          margin: 16px 0 6px;
          font-size: 18px;
          font-weight: 600;
          color: #fff;
        }
        .cm-message {
          margin: 0;
          color: #bdbdbd;
          overflow-wrap: anywhere;
        }
        .cm-actions {
          display: flex;
          gap: 10px;
          margin-top: 24px;
        }
        .cm-btn {
          flex: 1;
          padding: 11px 16px;
          border-radius: 8px;
          border: 1px solid transparent;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
          transition: filter 0.2s, transform 0.15s, background-color 0.2s;
        }
        .cm-btn:active {
          transform: scale(0.98);
        }
        .cm-btn:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
        .cm-cancel {
          background: transparent;
          border-color: #3a3a3a;
          color: #ececec;
        }
        .cm-cancel:hover:not(:disabled) {
          background: #1f1f1f;
        }
        .cm-danger {
          background: #c0392b;
          color: #fff;
        }
        .cm-danger:hover:not(:disabled) {
          filter: brightness(1.12);
        }
        .cm-btn:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: 2px;
        }
        @keyframes cm-fade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes cm-pop {
          from { opacity: 0; transform: translateY(8px) scale(0.97); }
          to { opacity: 1; transform: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .cm-overlay,
          .cm-box { animation: none; }
        }
      `}</style>
    </div>,
    document.body
  );
}
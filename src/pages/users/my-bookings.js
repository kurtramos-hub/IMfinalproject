import { useCallback, useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { getCustomerUser } from "../../lib/customerAuth";
import { requestApi } from "../../lib/bookingsClient";
import {
  DOWNPAYMENT_PERCENT,
  PAYMENT_NOTE,
  MAX_GUESTS,
  canCustomerCancel,
  MIN_GUESTS,
  formatDateLong,
  formatTime,
  peso,
} from "../../lib/bookingRules";

export async function getServerSideProps({ req, res }) {
  res.setHeader("Cache-Control", "private, no-store");

  const user = await getCustomerUser(req);
  if (!user) {
    return { redirect: { destination: "/Authentication/login", permanent: false } };
  }

  return { props: {} };
}

const STATUS_TEXT = {
  pending: "Pending",
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled: "Cancelled",
};

export default function MyBookings() {
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [guestValue, setGuestValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [openId, setOpenId] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const router = useRouter();

  const load = useCallback(async () => {
    try {
      setBookings(await requestApi("/api/users/bookings"));
      setError("");
    } catch (err) {
      setError(err.message || "We couldn't load your bookings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Coming from Order History in the profile: show that booking and its dishes
  const focusId = Number(router.query.booking);

  useEffect(() => {
    if (loading || !Number.isInteger(focusId) || focusId < 1) return;

    setOpenId(focusId);
    document
      .getElementById(`booking-${focusId}`)
      ?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [loading, focusId]);

  function startEdit(booking) {
    setEditingId(booking.id);
    setGuestValue(String(booking.guests));
    setError("");
    setNotice("");
  }

  async function cancelBooking(booking) {
    const ok = window.confirm(
      `Cancel booking #${booking.id} (${booking.package_name || booking.type}) on ${formatDateLong(
        booking.date
      )}?\n\nThis cannot be undone.`
    );
    if (!ok) return;

    setCancellingId(booking.id);
    setError("");
    setNotice("");

    try {
      await requestApi("/api/users/bookings", "PUT", { id: booking.id, action: "cancel" });
      setNotice(`Booking #${booking.id} was cancelled.`);
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err.message || "We couldn't cancel your booking.");
      // the booking may have been confirmed in the meantime
      await load();
    } finally {
      setCancellingId(null);
    }
  }

  async function saveGuests(booking) {
    const guests = Number(guestValue);

    if (!Number.isInteger(guests) || guests < MIN_GUESTS || guests > MAX_GUESTS) {
      setError(`Guests must be a whole number from ${MIN_GUESTS} to ${MAX_GUESTS}.`);
      return;
    }

    setSaving(true);
    setError("");

    try {
      await requestApi("/api/users/bookings", "PUT", { id: booking.id, guests });
      setNotice(`Booking #${booking.id} updated.`);
      setEditingId(null);
      await load();
    } catch (err) {
      setError(err.message || "We couldn't update your booking.");
      // the booking may have been confirmed in the meantime
      await load();
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="mb-page">
      <Head>
        <title>{`My bookings | Dorothy's Kitchen`}</title>
      </Head>

      <div className="mb-wrap">
        <Link href="/" className="mb-back" aria-label="Back to home">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="19" x2="5" y1="12" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
        </Link>

        <h1 className="mb-title">My bookings</h1>

        {error && (
          <p className="mb-error" role="alert">
            {error}
          </p>
        )}

        {notice && (
          <p className="mb-notice" role="status">
            {notice}
          </p>
        )}

        {loading ? (
          <p className="mb-empty">Loading your bookings...</p>
        ) : bookings.length === 0 ? (
          <div className="mb-empty">
            <p>You have no bookings yet.</p>
            <Link href="/users/package" className="mb-btn">Book now</Link>
          </div>
        ) : (
          <ul className="mb-list">
            {bookings.map((b) => {
              const editing = editingId === b.id;
              const open = openId === b.id;
              const paid = b.downpayment_status === "paid";
              const hasDownpayment =
                b.downpayment_amount !== null && b.downpayment_amount !== undefined;
              const canEdit = b.status === "pending" && !paid;
              const canCancel = canCustomerCancel(b);

              return (
                <li
                  key={b.id}
                  id={`booking-${b.id}`}
                  className={`mb-card${focusId === b.id ? " focus" : ""}`}
                >
                  <div className="mb-top">
                    <div>
                      <p className="mb-pkg">{b.package_name || b.type}</p>
                      <p className="mb-meta">
                        Booking #{b.id} &bull; {b.type}
                      </p>
                    </div>

                    <span className={`mb-pill ${b.status}`}>
                      {STATUS_TEXT[b.status] || b.status}
                    </span>
                  </div>

                  <dl className="mb-grid">
                    <div>
                      <dt>Date</dt>
                      <dd>{formatDateLong(b.date)}</dd>
                    </div>
                    <div>
                      <dt>Start time</dt>
                      <dd>{b.time ? formatTime(b.time) : "To be confirmed"}</dd>
                    </div>
                    <div>
                      <dt>Venue</dt>
                      <dd>{b.venue || "—"}</dd>
                    </div>
                    <div>
                      <dt>Guests</dt>
                      <dd>
                        {editing ? (
                          <span className="mb-edit">
                            <input
                              type="number"
                              inputMode="numeric"
                              min={MIN_GUESTS}
                              max={MAX_GUESTS}
                              step="1"
                              value={guestValue}
                              onChange={(e) => setGuestValue(e.target.value)}
                              aria-label="Number of guests"
                            />
                            <button
                              type="button"
                              className="mb-btn small"
                              onClick={() => saveGuests(b)}
                              disabled={saving}
                            >
                              {saving ? "Saving..." : "Save"}
                            </button>
                            <button
                              type="button"
                              className="mb-btn small ghost"
                              onClick={() => setEditingId(null)}
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          b.guests
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="mb-total">
                    <span>Total</span>
                    <b>{peso(b.amount)}</b>
                  </div>

                  {hasDownpayment && b.status !== "cancelled" && (
                    <>
                      <div className="mb-dp">
                        <span>Downpayment ({DOWNPAYMENT_PERCENT}%)</span>
                        <b>{peso(b.downpayment_amount)}</b>
                        <span className={`mb-dp-pill ${paid ? "paid" : "unpaid"}`}>
                          {paid ? "Paid" : "Unpaid"}
                        </span>
                      </div>

                      {!paid && b.status === "pending" && (
                        <p className="mb-pay">{PAYMENT_NOTE}</p>
                      )}
                    </>
                  )}

                  {b.items.length > 0 && (
                    <>
                      <button
                        type="button"
                        className="mb-link"
                        aria-expanded={open}
                        onClick={() => setOpenId(open ? null : b.id)}
                      >
                        {open ? "Hide dishes −" : "View dishes +"}
                      </button>

                      {open && (
                        <ul className="mb-dishes">
                          {b.items.map((item, index) => (
                            <li key={`${b.id}-${index}`}>
                              <span>{item.section}</span>
                              <b>{item.name}</b>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}

                  <div className="mb-actions">
                    {canEdit && !editing && (
                      <button type="button" className="mb-btn small" onClick={() => startEdit(b)}>
                        Change guests
                      </button>
                    )}

                    {canCancel && !editing && (
                      <button
                        type="button"
                        className="mb-btn small danger"
                        onClick={() => cancelBooking(b)}
                        disabled={cancellingId === b.id}
                      >
                        {cancellingId === b.id ? "Cancelling..." : "Cancel booking"}
                      </button>
                    )}

                    {b.status === "pending" && paid && (
                      <p className="mb-lock">
                        We received your downpayment, so this booking can&apos;t be changed or cancelled
                        here. Please contact us if you need to make a change.
                      </p>
                    )}

                    {b.status === "confirmed" && (
                      <p className="mb-lock">
                        Your booking is confirmed, so it can&apos;t be changed or cancelled here. Please
                        contact us if you need to make a change.
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <style jsx global>{`
        .mb-page {
          min-height: 100vh;
          padding: 36px 20px 64px;
          background: #000;
          color: #ececec;
          font: 14px/1.45 "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
        }
        .mb-wrap {
          max-width: 720px;
          margin: 0 auto;
        }
        .mb-back {
          display: inline-grid;
          place-items: center;
          width: 40px;
          height: 40px;
          border-radius: 10px;
          color: #fff;
          transition: background-color 0.2s;
        }
        .mb-back:hover {
          background: #1f1f1f;
        }
        .mb-title {
          margin: 8px 0 28px;
          text-align: center;
          font-size: 26px;
          font-weight: 500;
          color: #d6b335;
        }
        .mb-error,
        .mb-notice {
          margin: 0 0 16px;
          padding: 10px 14px;
          border-radius: 8px;
          font-size: 13px;
        }
        .mb-error {
          border: 1px solid #693232;
          background: #291414;
          color: #ffaaaa;
        }
        .mb-notice {
          border: 1px solid #315a31;
          background: #142514;
          color: #a6e6a0;
        }
        .mb-empty {
          padding: 40px 0;
          text-align: center;
          color: #9a9a9a;
        }
        .mb-empty .mb-btn {
          margin-top: 12px;
        }
        .mb-list {
          display: flex;
          flex-direction: column;
          gap: 18px;
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .mb-card {
          padding: 22px;
          border: 1px solid #2d2d2d;
          border-radius: 14px;
          background: #121212;
        }
        .mb-top {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
        }
        .mb-pkg {
          margin: 0;
          font-size: 18px;
          font-weight: 600;
          color: #d6b335;
        }
        .mb-meta {
          margin: 2px 0 0;
          font-size: 12px;
          color: #9a9a9a;
        }
        .mb-pill {
          flex: none;
          padding: 3px 12px;
          border-radius: 999px;
          font-size: 11px;
        }
        .mb-pill.pending {
          background: #5a4d1c;
          color: #e6c84a;
        }
        .mb-pill.confirmed {
          background: #2c5a27;
          color: #86d97a;
        }
        .mb-pill.completed {
          background: #2a3c52;
          color: #8dbbe8;
        }
        .mb-pill.cancelled {
          background: #5a2424;
          color: #e88d8d;
        }
        .mb-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px 20px;
          margin: 18px 0 0;
        }
        .mb-grid dt {
          margin-bottom: 2px;
          font-size: 10px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #9a9a9a;
        }
        .mb-grid dd {
          margin: 0;
          overflow-wrap: anywhere;
        }
        .mb-edit {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
        }
        .mb-edit input {
          width: 88px;
          padding: 8px 10px;
          border: 1px solid #66551e;
          border-radius: 8px;
          background: #0b0b0b;
          color: #ececec;
          font: inherit;
        }
        .mb-total {
          display: flex;
          justify-content: space-between;
          margin-top: 18px;
          padding: 12px 14px;
          border-radius: 10px;
          background: #1a170a;
        }
        .mb-total b {
          color: #d6b335;
          font-size: 17px;
        }
        .mb-dp {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px 12px;
          margin-top: 12px;
          font-size: 13px;
        }
        .mb-dp span:first-child {
          color: #bdbdbd;
        }
        .mb-dp b {
          color: #ececec;
        }
        .mb-dp-pill {
          padding: 2px 10px;
          border-radius: 999px;
          font-size: 11px;
        }
        .mb-dp-pill.paid {
          background: #2c5a27;
          color: #86d97a;
        }
        .mb-dp-pill.unpaid {
          background: #5a4d1c;
          color: #e6c84a;
        }
        .mb-pay {
          margin: 12px 0 0;
          padding: 10px 14px;
          border: 1px solid #66551e;
          border-radius: 10px;
          background: #1a170a;
          font-size: 12px;
          line-height: 1.6;
          color: #e6c84a;
        }
        .mb-link {
          margin-top: 14px;
          padding: 0;
          border: 0;
          background: none;
          color: #d6b335;
          font: inherit;
          font-size: 12px;
          cursor: pointer;
        }
        .mb-link:hover {
          text-decoration: underline;
        }
        .mb-dishes {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin: 12px 0 0;
          padding: 0;
          list-style: none;
        }
        .mb-dishes li {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          padding: 8px 12px;
          border-radius: 8px;
          background: #1a1a1a;
          font-size: 12px;
        }
        .mb-dishes li span {
          color: #9a9a9a;
        }
        .mb-dishes li b {
          font-weight: 500;
          text-align: right;
        }
        .mb-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
          margin-top: 16px;
        }
        .mb-card.focus {
          border-color: #d6b335;
          box-shadow: 0 0 0 1px #d6b335;
        }
        .mb-btn.danger {
          background: #351919;
          border-color: #693232;
          color: #ffaaaa;
        }
        .mb-actions:empty {
          display: none;
        }
        .mb-lock {
          margin: 0;
          font-size: 12px;
          color: #9a9a9a;
        }
        .mb-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 11px 22px;
          border: 1px solid #d6b335;
          border-radius: 8px;
          background: #d6b335;
          color: #111;
          font: inherit;
          font-weight: 600;
          text-decoration: none;
          cursor: pointer;
          transition: filter 0.2s;
        }
        .mb-btn.small {
          padding: 7px 14px;
          font-size: 12px;
        }
        .mb-btn.ghost {
          background: transparent;
          color: #d6b335;
        }
        .mb-btn:hover {
          filter: brightness(1.08);
        }
        .mb-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .mb-btn:focus-visible,
        .mb-link:focus-visible,
        .mb-back:focus-visible,
        .mb-edit input:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: 2px;
        }
        @media (max-width: 480px) {
          .mb-grid {
            grid-template-columns: 1fr;
          }
          .mb-card {
            padding: 18px;
          }
        }
      `}</style>
    </main>
  );
}
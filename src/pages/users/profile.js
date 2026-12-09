import { useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { sql } from "../../lib/db";
import { getCustomerFromRequest } from "../../lib/customerAuth";
import { formatDate, money, requestApi } from "../../lib/bookingsClient";
import { canCustomerCancel, formatTime } from "../../lib/bookingRules";
import {
  AddressesPanel,
  EditAccountForm,
  HelpPanel,
  LegalPanel,
  NotificationsPanel,
  PaymentPanel,
} from "../../components/profile/panels";

export async function getServerSideProps({ req, res }) {
  res.setHeader("Cache-Control", "private, no-store");

  const login = { redirect: { destination: "/Authentication/login", permanent: false } };

  const payload = getCustomerFromRequest(req);
  if (!payload) return login;

  const users = await sql`
    SELECT id, full_name, email, phone, created_at
      FROM users
     WHERE id = ${payload.id}
  `;
  const user = users[0];
  if (!user) return login;

  // Bookings are matched to the account by email
  let bookings = [];
  try {
    const rows = await sql`
      SELECT
        b.id,
        to_char(b.event_date, 'YYYY-MM-DD') AS date,
        to_char(b.event_time, 'HH24:MI') AS time,
        b.event_type AS type,
        b.guests,
        b.status,
        b.amount::float AS amount,
        COALESCE(b.package_name, '') AS package_name,
        COALESCE(b.venue, '') AS venue,
        b.downpayment_amount::float AS downpayment_amount,
        COALESCE(b.downpayment_status, 'unpaid') AS downpayment_status
      FROM bookings b
      JOIN customers c ON c.id = b.customer_id
      WHERE lower(c.email) = lower(${user.email})
      ORDER BY b.event_date DESC, b.event_time DESC, b.id DESC
    `;
    bookings = rows.map((b) => ({
      id: Number(b.id),
      date: b.date,
      time: b.time,
      type: b.type,
      guests: Number(b.guests),
      status: b.status,
      amount: Number(b.amount || 0),
      package_name: b.package_name,
      venue: b.venue,
      downpayment_amount: b.downpayment_amount === null ? null : Number(b.downpayment_amount),
      downpayment_status: b.downpayment_status,
    }));
  } catch (err) {
    console.error("profile bookings error:", err);
  }

  // Number shown on the Notifications row (0 if the table is not created yet)
  let unread = 0;
  try {
    const counted = await sql`
      SELECT count(*)::int AS n
        FROM user_notifications
       WHERE user_id = ${Number(user.id)} AND is_read = false
    `;
    unread = Number(counted[0]?.n || 0);
  } catch (err) {
    console.error("profile notifications error:", err);
  }

  return {
    props: {
      profile: {
        name: user.full_name || "",
        email: user.email || "",
        phone: user.phone || "",
        memberSince: user.created_at ? new Date(user.created_at).getFullYear() : null,
      },
      bookings,
      unread,
    },
  };
}

const ROWS = [
  { key: "history", label: "Order History" },
  { key: "addresses", label: "Saved Addresses" },
  { key: "payment", label: "Payment Methods" },
  { key: "notifications", label: "Notifications" },
  { key: "help", label: "Help & Support" },
  { key: "terms", label: "Terms & Privacy" },
];

function Svg({ children, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export default function Profile({ profile: initialProfile, bookings: initialBookings, unread: initialUnread }) {
  const [profile, setProfile] = useState(initialProfile);
  const [bookings, setBookings] = useState(initialBookings);
  const [openOrder, setOpenOrder] = useState(null);
  const [cancellingId, setCancellingId] = useState(null);
  const [orderMsg, setOrderMsg] = useState({ error: "", notice: "" });
  const [editing, setEditing] = useState(false);
  const [savedNote, setSavedNote] = useState("");
  const [openKey, setOpenKey] = useState(null);
  const [unread, setUnread] = useState(initialUnread);

  const orders = bookings.filter((b) => b.status !== "cancelled").length;
  const spent = bookings
    .filter((b) => b.status === "confirmed" || b.status === "completed")
    .reduce((sum, b) => sum + b.amount, 0);

  async function cancelOrder(booking) {
    const ok = window.confirm(
      `Cancel booking #${booking.id} (${booking.package_name || booking.type}) on ${formatDate(
        booking.date
      )}?\n\nThis cannot be undone.`
    );
    if (!ok) return;

    setCancellingId(booking.id);
    setOrderMsg({ error: "", notice: "" });

    try {
      await requestApi("/api/users/bookings", "PUT", { id: booking.id, action: "cancel" });

      setBookings((prev) => prev.map((b) => (b.id === booking.id ? { ...b, status: "cancelled" } : b)));
      setOrderMsg({ error: "", notice: `Booking #${booking.id} was cancelled.` });
    } catch (err) {
      setOrderMsg({ error: err.message || "We couldn't cancel your booking.", notice: "" });
    } finally {
      setCancellingId(null);
    }
  }

  function onSaved(saved) {
    setProfile((prev) => ({ ...prev, name: saved.name, phone: saved.phone }));
    setEditing(false);
    setSavedNote("Your details were updated.");
    setTimeout(() => setSavedNote(""), 3000);
  }

  async function signOut() {
    try {
      await fetch("/api/Auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/";
    }
  }

  function renderPanel(key) {
    switch (key) {
      case "history":
        return (
          <div className="pf-history">
            {orderMsg.error && (
              <p className="pf-msg error" role="alert">
                {orderMsg.error}
              </p>
            )}
            {orderMsg.notice && (
              <p className="pf-msg ok" role="status">
                {orderMsg.notice}
              </p>
            )}

            {bookings.length === 0 ? (
              <p className="pf-empty">No orders yet.</p>
            ) : (
              <>
                <ul>
                  {bookings.map((b) => {
                    const open = openOrder === b.id;
                    const canCancel = canCustomerCancel(b);
                    const paid = b.downpayment_status === "paid";

                    return (
                      <li key={b.id} className={`pf-order${open ? " open" : ""}`}>
                        <button
                          type="button"
                          className="pf-order-head"
                          aria-expanded={open}
                          onClick={() => setOpenOrder(open ? null : b.id)}
                        >
                          <span className="pf-order-main">
                            <b>{b.type}</b>
                            <small>
                              {formatDate(b.date)}
                              {b.time ? ` • ${formatTime(b.time)}` : ""} • {b.guests} guest
                              {b.guests === 1 ? "" : "s"}
                              {b.package_name ? ` • ${b.package_name}` : ""}
                            </small>
                          </span>

                          <span className="pf-history-right">
                            <span>{money(b.amount)}</span>
                            <em className={`pf-pill pf-${b.status}`}>{b.status}</em>
                          </span>
                        </button>

                        {open && (
                          <div className="pf-order-body">
                            <dl>
                              <div>
                                <dt>Booking</dt>
                                <dd>#{b.id}</dd>
                              </div>
                              <div>
                                <dt>Package</dt>
                                <dd>{b.package_name || "—"}</dd>
                              </div>
                              <div>
                                <dt>Venue</dt>
                                <dd>{b.venue || "—"}</dd>
                              </div>
                              {b.downpayment_amount !== null && b.status !== "cancelled" && (
                                <div>
                                  <dt>Downpayment</dt>
                                  <dd>
                                    {money(b.downpayment_amount)} • {paid ? "Paid" : "Unpaid"}
                                  </dd>
                                </div>
                              )}
                            </dl>

                            <div className="pf-order-actions">
                              <Link href={`/users/my-bookings?booking=${b.id}`} className="pf-more">
                                View full details →
                              </Link>

                              {canCancel && (
                                <button
                                  type="button"
                                  className="pf-btn small danger"
                                  onClick={() => cancelOrder(b)}
                                  disabled={cancellingId === b.id}
                                >
                                  {cancellingId === b.id ? "Cancelling..." : "Cancel booking"}
                                </button>
                              )}
                            </div>

                            {!canCancel && (b.status === "pending" || b.status === "confirmed") && (
                              <p className="pf-order-note">
                                This booking can&apos;t be cancelled here anymore. Please contact us.
                              </p>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>

                <Link href="/users/my-bookings" className="pf-more">
                  Change guests or see all details in My bookings →
                </Link>
              </>
            )}
          </div>
        );
      case "addresses":
        return <AddressesPanel />;
      case "payment":
        return <PaymentPanel />;
      case "notifications":
        return <NotificationsPanel onUnread={setUnread} />;
      case "help":
        return <HelpPanel />;
      case "terms":
        return <LegalPanel />;
      default:
        return null;
    }
  }

  return (
    <main className="pf-page">
      <Head>
        <title>{`My Profile | Dorothy's Kitchen`}</title>
      </Head>

      <div className="pf-wrap">
        <Link href="/" className="pf-back" aria-label="Back to home">
          <Svg size={22}>
            <line x1="19" x2="5" y1="12" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </Svg>
        </Link>

        <section className="pf-card">
          <div className="pf-head">
            <div className="pf-avatar">
              <Svg size={26}>
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" />
              </Svg>
            </div>

            <div className="pf-head-text">
              <h1>{profile.name}</h1>
              {profile.memberSince && <p>Member since {profile.memberSince}</p>}
            </div>

            {!editing && (
              <button type="button" className="pf-btn small ghost" onClick={() => setEditing(true)}>
                Edit
              </button>
            )}
          </div>

          <hr />

          {savedNote && (
            <p className="pf-msg ok" role="status">
              {savedNote}
            </p>
          )}

          {editing ? (
            <EditAccountForm
              profile={profile}
              onSaved={onSaved}
              onCancel={() => setEditing(false)}
            />
          ) : (
            <ul className="pf-contact">
              <li>
                <Svg size={15}>
                  <rect width="20" height="16" x="2" y="4" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </Svg>
                {profile.email}
              </li>
              <li>
                <Svg size={15}>
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
                </Svg>
                {profile.phone || "No phone number yet"}
              </li>
            </ul>
          )}
        </section>

        <section className="pf-stats" aria-label="Summary">
          <div className="pf-stat">
            <b>{orders}</b>
            <span>Orders</span>
          </div>
          <div className="pf-stat">
            <b>{money(spent)}</b>
            <span>Spent</span>
          </div>
          <div className="pf-stat">
            <b>0</b>
            <span>Reviews</span>
          </div>
        </section>

        <ul className="pf-list">
          {ROWS.map((row) => {
            const open = openKey === row.key;

            return (
              <li key={row.key}>
                <button
                  type="button"
                  className="pf-row"
                  onClick={() => setOpenKey(open ? null : row.key)}
                  aria-expanded={open}
                >
                  <span>
                    {row.label}
                    {row.key === "notifications" && unread > 0 && (
                      <span className="pf-badge" aria-label={`${unread} unread`}>
                        {unread}
                      </span>
                    )}
                  </span>
                  <span className={`pf-chev${open ? " open" : ""}`}>
                    <Svg size={18}>
                      <polyline points="9 18 15 12 9 6" />
                    </Svg>
                  </span>
                </button>

                {open && renderPanel(row.key)}
              </li>
            );
          })}
        </ul>

        <button type="button" className="pf-signout" onClick={signOut}>
          <Svg size={16}>
            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" x2="9" y1="12" y2="12" />
          </Svg>
          Sign Out
        </button>
      </div>

      <style jsx global>{`
        .pf-page {
          min-height: 100vh;
          padding: 40px 20px 64px;
          background:
            radial-gradient(circle at 25% 15%, rgba(214, 179, 53, 0.18), transparent 38%),
            radial-gradient(circle at 80% 70%, rgba(214, 179, 53, 0.1), transparent 40%),
            #000;
          color: #ececec;
          font: 14px/1.4 "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
        }
        .pf-wrap {
          max-width: 760px;
          margin: 0 auto;
        }
        .pf-back {
          display: inline-grid;
          place-items: center;
          width: 40px;
          height: 40px;
          margin-bottom: 18px;
          border-radius: 10px;
          color: #fff;
          transition: background-color 0.2s;
        }
        .pf-back:hover {
          background: #1f1f1f;
        }
        .pf-card {
          padding: 24px 28px;
          border: 1px solid #2d2d2d;
          border-radius: 10px;
          background: #161616;
        }
        .pf-head {
          display: flex;
          align-items: center;
          gap: 18px;
        }
        .pf-head-text {
          flex: 1;
          min-width: 0;
        }
        .pf-avatar {
          display: grid;
          place-items: center;
          flex: none;
          width: 64px;
          height: 64px;
          border: 1px solid #8a7420;
          border-radius: 50%;
          background: #2b2610;
          color: #d6b335;
        }
        .pf-head h1 {
          margin: 0;
          font-size: 20px;
          font-weight: 600;
          color: #fff;
          overflow-wrap: anywhere;
        }
        .pf-head p {
          margin: 2px 0 0;
          font-size: 12px;
          color: #9a9a9a;
        }
        .pf-card hr {
          margin: 20px 0 16px;
          border: 0;
          border-top: 1px solid #2d2d2d;
        }
        .pf-contact {
          display: flex;
          flex-direction: column;
          gap: 10px;
          margin: 0;
          padding: 0;
          list-style: none;
          font-size: 13px;
          color: #cfcfcf;
        }
        .pf-contact li {
          display: flex;
          align-items: center;
          gap: 10px;
          overflow-wrap: anywhere;
        }
        .pf-contact svg {
          flex: none;
          color: #9a9a9a;
        }

        .pf-stats {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 150px));
          justify-content: center;
          gap: 14px;
          margin: 40px 0;
        }
        .pf-stat {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
          padding: 22px 8px;
          border: 1px solid #2d2d2d;
          border-radius: 10px;
          background: #161616;
        }
        .pf-stat b {
          font-size: 22px;
          font-weight: 500;
          color: #d6b335;
        }
        .pf-stat span {
          font-size: 14px;
          color: #cfcfcf;
        }

        .pf-list {
          margin: 0;
          padding: 0;
          list-style: none;
          border: 1px solid #2d2d2d;
          border-radius: 10px;
          background: #161616;
          overflow: hidden;
        }
        .pf-list > li + li {
          border-top: 1px solid #2d2d2d;
        }
        .pf-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          width: 100%;
          padding: 16px 24px;
          border: 0;
          background: none;
          color: #ececec;
          font: inherit;
          font-size: 13px;
          text-align: left;
          cursor: pointer;
          transition: background-color 0.2s;
        }
        .pf-row:hover {
          background: #1f1f1f;
        }
        .pf-row:focus-visible,
        .pf-signout:focus-visible,
        .pf-back:focus-visible,
        .pf-btn:focus-visible,
        .pf-link:focus-visible,
        .pf-tab:focus-visible,
        .pf-note:focus-visible,
        .pf-more:focus-visible,
        .pf-faq summary:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: 2px;
        }
        .pf-chev {
          display: inline-grid;
          color: #cfcfcf;
          transition: transform 0.25s ease;
        }
        .pf-chev.open {
          transform: rotate(90deg);
        }
        .pf-badge {
          display: inline-grid;
          place-items: center;
          min-width: 20px;
          height: 20px;
          margin-left: 10px;
          padding: 0 6px;
          border-radius: 999px;
          background: #d6b335;
          color: #111;
          font-size: 11px;
          font-weight: 700;
        }

        /* Order history */
        .pf-history {
          padding: 4px 24px 18px;
          background: #121212;
        }
        .pf-history ul {
          display: flex;
          flex-direction: column;
          gap: 10px;
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .pf-order {
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #1a1a1a;
          overflow: hidden;
          transition: border-color 0.2s;
        }
        .pf-order:hover,
        .pf-order.open {
          border-color: #66551e;
        }
        .pf-order-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          width: 100%;
          padding: 12px 14px;
          border: 0;
          background: none;
          color: inherit;
          font: inherit;
          text-align: left;
          cursor: pointer;
        }
        .pf-order-head:hover {
          background: #202020;
        }
        .pf-order-head:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: -2px;
        }
        .pf-order-main {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }
        .pf-order-body {
          padding: 4px 14px 14px;
          border-top: 1px solid #2d2d2d;
        }
        .pf-order-body dl {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px 16px;
          margin: 12px 0 0;
        }
        .pf-order-body dt {
          margin-bottom: 2px;
          font-size: 10px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #9a9a9a;
        }
        .pf-order-body dd {
          margin: 0;
          font-size: 12px;
          overflow-wrap: anywhere;
        }
        .pf-order-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px 16px;
          margin-top: 14px;
        }
        .pf-order-actions .pf-more {
          margin-top: 0;
        }
        .pf-order-note {
          margin: 10px 0 0;
          font-size: 11px;
          color: #9a9a9a;
        }
        .pf-btn.danger {
          background: #351919;
          border-color: #693232;
          color: #ffaaaa;
        }
        .pf-field-hint {
          font-size: 11px;
          color: #8a8a8a;
        }
        .pf-history b {
          display: block;
          font-size: 13px;
        }
        .pf-history small {
          font-size: 11px;
          color: #9a9a9a;
        }
        .pf-history-right {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 6px;
          font-size: 13px;
        }
        .pf-more {
          display: inline-block;
          margin-top: 14px;
          font-size: 12px;
          color: #d6b335;
        }
        .pf-more:hover {
          text-decoration: underline;
        }
        .pf-pill {
          padding: 2px 10px;
          border-radius: 999px;
          font-size: 10px;
          font-style: normal;
          text-transform: capitalize;
        }
        .pf-pending { background: #5a4d1c; color: #e6c84a; }
        .pf-confirmed { background: #2c5a27; color: #86d97a; }
        .pf-completed { background: #2a3c52; color: #8dbbe8; }
        .pf-cancelled { background: #5a2424; color: #e88d8d; }

        /* Panels (addresses, payments, notifications, help, terms) */
        .pf-panel {
          padding: 16px 24px 22px;
          background: #121212;
        }
        .pf-empty {
          margin: 10px 0;
          text-align: center;
          color: #9a9a9a;
        }
        .pf-hint {
          margin: 0 0 14px;
          font-size: 12px;
          color: #9a9a9a;
        }
        .pf-msg {
          margin: 0 0 12px;
          padding: 9px 12px;
          border-radius: 8px;
          font-size: 12px;
        }
        .pf-msg.error {
          border: 1px solid #693232;
          background: #291414;
          color: #ffaaaa;
        }
        .pf-msg.ok {
          border: 1px solid #315a31;
          background: #142514;
          color: #a6e6a0;
        }
        .pf-callout {
          margin-bottom: 16px;
          padding: 14px 16px;
          border: 1px solid #66551e;
          border-radius: 10px;
          background: #1a170a;
          font-size: 12px;
          line-height: 1.6;
        }
        .pf-callout b {
          display: block;
          margin-bottom: 4px;
          color: #d6b335;
          font-size: 13px;
        }
        .pf-callout p {
          margin: 0 0 4px;
          color: #e6e1c8;
        }
        .pf-callout a {
          color: #d6b335;
        }
        .pf-callout a:hover {
          text-decoration: underline;
        }

        .pf-items {
          display: flex;
          flex-direction: column;
          gap: 10px;
          margin: 0 0 14px;
          padding: 0;
          list-style: none;
        }
        .pf-item {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 14px;
          padding: 12px 14px;
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #1a1a1a;
        }
        .pf-item.unread {
          border-color: #66551e;
          background: #1c190c;
        }
        .pf-item-main {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
          font-size: 12px;
          color: #cfcfcf;
          overflow-wrap: anywhere;
        }
        .pf-item-main b {
          font-size: 13px;
          color: #fff;
        }
        .pf-item-actions {
          display: flex;
          flex: none;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 4px 14px;
        }
        .pf-tag {
          margin-left: 8px;
          padding: 1px 8px;
          border-radius: 999px;
          background: #3b3410;
          color: #d6b335;
          font-size: 10px;
          font-weight: 500;
        }
        .pf-link {
          padding: 0;
          border: 0;
          background: none;
          color: #d6b335;
          font: inherit;
          font-size: 12px;
          cursor: pointer;
        }
        .pf-link:hover {
          text-decoration: underline;
        }
        .pf-link.danger {
          color: #f08a8a;
        }

        /* Notifications */
        .pf-note {
          display: flex;
          flex-direction: column;
          gap: 3px;
          width: 100%;
          padding: 0;
          border: 0;
          background: none;
          color: #cfcfcf;
          font: inherit;
          font-size: 12px;
          text-align: left;
          cursor: pointer;
        }
        .pf-note b {
          font-size: 13px;
          color: #fff;
        }
        .pf-note small {
          font-size: 11px;
          color: #8a8a8a;
        }
        .pf-dot {
          display: inline-block;
          width: 8px;
          height: 8px;
          margin-right: 8px;
          border-radius: 50%;
          background: #d6b335;
        }

        /* Forms */
        .pf-form {
          display: flex;
          flex-direction: column;
          gap: 14px;
          margin-top: 6px;
        }
        .pf-field {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .pf-field label {
          font-size: 12px;
          color: #9a9a9a;
        }
        .pf-field input,
        .pf-field select,
        .pf-field textarea {
          box-sizing: border-box;
          width: 100%;
          padding: 10px 13px;
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #0b0b0b;
          color: #ececec;
          font: inherit;
          color-scheme: dark;
        }
        .pf-field textarea {
          resize: vertical;
        }
        .pf-field input:focus-visible,
        .pf-field select:focus-visible,
        .pf-field textarea:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: 1px;
        }
        .pf-actions {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
        }
        .pf-btn {
          padding: 10px 20px;
          border: 1px solid #d6b335;
          border-radius: 8px;
          background: #d6b335;
          color: #111;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
          transition: filter 0.2s;
        }
        .pf-btn:hover {
          filter: brightness(1.08);
        }
        .pf-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .pf-btn.small {
          padding: 7px 14px;
          font-size: 12px;
        }
        .pf-btn.ghost {
          background: transparent;
          color: #d6b335;
        }

        /* Help & support */
        .pf-sub {
          margin: 6px 0 10px;
          font-size: 12px;
          font-weight: 600;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #9a9a9a;
        }
        .pf-faq {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .pf-faq details {
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #1a1a1a;
        }
        .pf-faq summary {
          padding: 12px 14px;
          font-size: 13px;
          cursor: pointer;
          list-style: none;
        }
        .pf-faq summary::-webkit-details-marker {
          display: none;
        }
        .pf-faq summary::after {
          content: "+";
          float: right;
          color: #d6b335;
        }
        .pf-faq details[open] summary::after {
          content: "−";
        }
        .pf-faq p {
          margin: 0;
          padding: 0 14px 14px;
          font-size: 12px;
          line-height: 1.65;
          color: #cfcfcf;
        }

        /* Terms & privacy */
        .pf-tabs {
          display: flex;
          gap: 8px;
          margin-bottom: 16px;
        }
        .pf-tab {
          padding: 7px 16px;
          border: 1px solid #2d2d2d;
          border-radius: 999px;
          background: #1a1a1a;
          color: #ececec;
          font: inherit;
          font-size: 12px;
          cursor: pointer;
        }
        .pf-tab.on {
          border-color: #d6b335;
          background: #d6b335;
          color: #111;
          font-weight: 600;
        }
        .pf-legal section + section {
          margin-top: 16px;
        }
        .pf-legal h3 {
          margin: 0 0 4px;
          font-size: 13px;
          color: #d6b335;
        }
        .pf-legal p {
          margin: 0;
          font-size: 12px;
          line-height: 1.7;
          color: #cfcfcf;
        }

        .pf-signout {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          width: 100%;
          max-width: 300px;
          margin: 44px auto 0;
          padding: 13px 16px;
          border: 1px solid #5a2424;
          border-radius: 8px;
          background: #2a1212;
          color: #f06a6a;
          font: inherit;
          font-size: 13px;
          cursor: pointer;
          transition: background-color 0.2s;
        }
        .pf-signout:hover {
          background: #3a1717;
        }

        @media (max-width: 560px) {
          .pf-stats { grid-template-columns: repeat(3, 1fr); }
          .pf-card { padding: 20px; }
          .pf-panel,
          .pf-history { padding-left: 16px; padding-right: 16px; }
          .pf-order-body dl { grid-template-columns: 1fr; }
          .pf-item { flex-direction: column; align-items: flex-start; }
          .pf-item-actions { justify-content: flex-start; }
          .pf-row { padding: 16px; }
        }
      `}</style>
    </main>
  );
}
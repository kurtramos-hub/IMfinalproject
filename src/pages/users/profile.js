import { useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { sql } from "../../lib/db";
import { getCustomerFromRequest } from "../../lib/customerAuth";
import { formatDate, formatTime, money } from "../../lib/bookingsClient";
import { DOWNPAYMENT_PERCENT, GAP_HOURS } from "../../lib/bookingRules";
import {
  GCASH_NAME,
  GCASH_NUMBER,
  PAYMENT_ADDRESS,
  PAYMENT_METHODS,
  paymentLabel,
} from "../../lib/paymentMethods";

const PHONES = [
  { label: "0910 556 0400", href: "tel:09105560400" },
  { label: "0915 532 9298", href: "tel:09155329298" },
];
const SHOP_ADDRESS = "No. 28 Bangus St., Brgy. Wilfredo Aquino";
const MAX_ADDRESSES = 10;

// Whole days from today to a date, both as "YYYY-MM-DD"
function daysUntil(dateKey, todayKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [ty, tm, td] = todayKey.split("-").map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(ty, tm - 1, td)) / 86400000);
}

// Updates made from the customer's own bookings
function buildNotifications(bookings, todayKey) {
  const reminders = [];
  const todo = [];
  const others = [];

  for (const b of bookings) {
    const when = `${formatDate(b.date)}${b.time ? ` at ${formatTime(b.time)}` : ""}`;
    const active = b.status === "pending" || b.status === "confirmed";
    const dp = b.downpayment_amount === null ? "" : money(b.downpayment_amount);

    if (active) {
      const days = daysUntil(b.date, todayKey);
      if (days >= 0 && days <= 7) {
        const label = days === 0 ? "today" : days === 1 ? "tomorrow" : `in ${days} days`;
        reminders.push({
          days,
          key: `soon-${b.id}`,
          tone: "info",
          title: `Your event is ${label}`,
          text: `${b.type} • ${when} (Booking #${b.id})`,
        });
      }
    }

    if (b.status === "pending") {
      todo.push({
        key: `pending-${b.id}`,
        tone: "warn",
        title: `Booking #${b.id} is pending`,
        text:
          b.downpayment_status === "paid"
            ? "We received your downpayment. Our team will confirm your booking shortly."
            : `Your booking is confirmed once your ${dp ? `${dp} ` : ""}downpayment is received.`,
      });
    }

    if (b.downpayment_status === "paid" && b.status !== "cancelled") {
      others.push({
        key: `paid-${b.id}`,
        tone: "good",
        title: "Downpayment received",
        text: `We received ${dp || "your downpayment"} for booking #${b.id}.`,
      });
    }
    if (b.status === "confirmed") {
      others.push({
        key: `confirmed-${b.id}`,
        tone: "good",
        title: `Booking #${b.id} is confirmed`,
        text: `${b.type} on ${when}.`,
      });
    }
    if (b.status === "completed") {
      others.push({
        key: `done-${b.id}`,
        tone: "info",
        title: `Booking #${b.id} is completed`,
        text: "Thank you for choosing Dorothy's Kitchen!",
      });
    }
    if (b.status === "cancelled") {
      others.push({
        key: `cancelled-${b.id}`,
        tone: "bad",
        title: `Booking #${b.id} was cancelled`,
        text: `${b.type} on ${when}.`,
      });
    }
  }

  reminders.sort((a, b) => a.days - b.days);

  return [
    ...reminders.map((r) => ({ key: r.key, tone: r.tone, title: r.title, text: r.text })),
    ...todo,
    ...others,
  ];
}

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
        b.downpayment_amount::float AS downpayment_amount,
        COALESCE(b.downpayment_status, 'unpaid') AS downpayment_status,
        b.payment_method,
        COALESCE(b.payment_reference, '') AS payment_reference,
        COALESCE(b.package_name, '') AS package_name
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
      downpayment_amount: b.downpayment_amount === null ? null : Number(b.downpayment_amount),
      downpayment_status: b.downpayment_status,
      payment_method: b.payment_method || null,
      payment_reference: b.payment_reference || "",
      package_name: b.package_name,
    }));
  } catch (err) {
    console.error("profile bookings error:", err);
  }

  // Saved addresses (empty if the table has not been created yet)
  let addresses = [];
  try {
    const rows = await sql`
      SELECT id, label, address, is_default
        FROM customer_addresses
       WHERE user_id = ${user.id}
       ORDER BY is_default DESC, id DESC
    `;
    addresses = rows.map((a) => ({
      id: Number(a.id),
      label: String(a.label),
      address: String(a.address),
      is_default: Boolean(a.is_default),
    }));
  } catch (err) {
    console.error("profile addresses error:", err);
  }

  const todayKey = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Manila" });

  return {
    props: {
      profile: {
        name: user.full_name || "",
        email: user.email || "",
        phone: user.phone || "",
        memberSince: user.created_at ? new Date(user.created_at).getFullYear() : null,
      },
      bookings,
      addresses,
      notifications: buildNotifications(bookings, todayKey),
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

const FAQ = [
  {
    q: "How far ahead do I need to book?",
    a: "We don't take same-day bookings. The booking page only lets you pick dates from the earliest available day onward.",
  },
  {
    q: "Why is a start time not available?",
    a: `We need ${GAP_HOURS} hours between bookings on the same day, so times close to another booking are blocked.`,
  },
  {
    q: "When is my booking confirmed?",
    a: `Your booking stays pending until we receive your ${DOWNPAYMENT_PERCENT}% downpayment. Once it's received, the status changes to confirmed.`,
  },
  {
    q: "How can I pay?",
    a: "You can pay in cash or by debit card at our location, or send the downpayment through GCash. See Payment Methods for the details.",
  },
  {
    q: "Can I change the number of guests?",
    a: "Yes, while your booking is pending and your downpayment hasn't been received. After that, please contact us.",
  },
  {
    q: "Is transportation included?",
    a: "Transportation is free within 10 km of our location. Outside that, extra charges apply and our team will confirm them with you.",
  },
];

function methodNote(value) {
  if (value === "cash") return `Pay your downpayment in cash at ${PAYMENT_ADDRESS}.`;
  if (value === "debit_card") return `Pay by debit card at ${PAYMENT_ADDRESS}.`;
  if (value === "gcash") {
    return GCASH_NUMBER
      ? `Send it to ${GCASH_NUMBER}${GCASH_NAME ? ` (${GCASH_NAME})` : ""}.`
      : "Our team will message you the GCash details.";
  }
  return "Ask our team for the details.";
}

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

// Customer requests: a 401 sends the customer (not staff) to the login page
async function api(url, method = "GET", body) {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  if (res.status === 401) {
    window.location.href = "/Authentication/login";
    throw new Error("Please log in again.");
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || "Something went wrong.");
  return data;
}

export default function Profile({
  profile,
  bookings,
  addresses: initialAddresses,
  notifications,
}) {
  const [openKey, setOpenKey] = useState(null);

  const [addresses, setAddresses] = useState(initialAddresses);
  const [editing, setEditing] = useState(null); // null, "new", or an address id
  const [form, setForm] = useState({ label: "", address: "", is_default: false });
  const [saving, setSaving] = useState(false);
  const [addrError, setAddrError] = useState("");

  const orders = bookings.filter((b) => b.status !== "cancelled").length;
  const spent = bookings
    .filter((b) => b.status === "confirmed" || b.status === "completed")
    .reduce((sum, b) => sum + b.amount, 0);

  const editingDefault =
    editing !== null &&
    editing !== "new" &&
    Boolean(addresses.find((a) => a.id === editing)?.is_default);

  function toggleRow(key) {
    setOpenKey((current) => (current === key ? null : key));
  }

  function startAdd() {
    setEditing("new");
    setForm({ label: "", address: "", is_default: addresses.length === 0 });
    setAddrError("");
  }

  function startEdit(a) {
    setEditing(a.id);
    setForm({ label: a.label, address: a.address, is_default: a.is_default });
    setAddrError("");
  }

  function cancelForm() {
    setEditing(null);
    setAddrError("");
  }

  async function saveAddress(event) {
    event.preventDefault();
    setAddrError("");

    const label = form.label.trim();
    const address = form.address.trim();

    if (!label) {
      setAddrError("Give the address a short name, like Home or Office.");
      return;
    }
    if (address.length < 5) {
      setAddrError("Please enter the full address.");
      return;
    }

    setSaving(true);
    try {
      const data =
        editing === "new"
          ? await api("/api/users/addresses", "POST", {
              label,
              address,
              is_default: form.is_default,
            })
          : await api("/api/users/addresses", "PUT", {
              id: editing,
              label,
              address,
              is_default: form.is_default,
            });

      setAddresses(data.addresses);
      setEditing(null);
    } catch (err) {
      setAddrError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function makeDefault(a) {
    setAddrError("");
    try {
      const data = await api("/api/users/addresses", "PUT", {
        id: a.id,
        label: a.label,
        address: a.address,
        is_default: true,
      });
      setAddresses(data.addresses);
    } catch (err) {
      setAddrError(err.message);
    }
  }

  async function removeAddress(a) {
    if (!window.confirm(`Delete "${a.label}"?`)) return;

    setAddrError("");
    try {
      const data = await api(`/api/users/addresses?id=${encodeURIComponent(a.id)}`, "DELETE");
      setAddresses(data.addresses);
      if (editing === a.id) setEditing(null);
    } catch (err) {
      setAddrError(err.message);
    }
  }

  async function signOut() {
    try {
      await fetch("/api/Auth/logout", { method: "POST" });
    } finally {
      window.location.href = "/";
    }
  }

  function renderPanel(key) {
    if (key === "history") {
      return (
        <div className="pf-history">
          {bookings.length === 0 ? (
            <p className="pf-empty">No orders yet.</p>
          ) : (
            <ul>
              {bookings.map((b) => (
                <li key={b.id}>
                  <div>
                    <b>{b.type}</b>
                    <small>
                      {formatDate(b.date)}
                      {b.time ? ` • ${formatTime(b.time)}` : ""} • {b.guests} guest
                      {b.guests === 1 ? "" : "s"}
                      {b.package_name ? ` • ${b.package_name}` : ""}
                    </small>
                  </div>

                  <div className="pf-history-right">
                    <span>{money(b.amount)}</span>
                    <em className={`pf-pill pf-${b.status}`}>{b.status}</em>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (key === "addresses") {
      return (
        <div className="pf-history">
          {editing === null && addrError && (
            <p className="pf-error" role="alert">
              {addrError}
            </p>
          )}

          {addresses.length === 0 && editing === null && (
            <p className="pf-empty">No saved addresses yet.</p>
          )}

          {addresses.length > 0 && (
            <ul>
              {addresses.map((a) => (
                <li key={a.id}>
                  <div>
                    <b>
                      {a.label}
                      {a.is_default && <span className="pf-default">Default</span>}
                    </b>
                    <small>{a.address}</small>
                  </div>

                  <div className="pf-actions">
                    {!a.is_default && (
                      <button type="button" className="pf-btn" onClick={() => makeDefault(a)}>
                        Make default
                      </button>
                    )}
                    <button type="button" className="pf-btn" onClick={() => startEdit(a)}>
                      Edit
                    </button>
                    <button type="button" className="pf-btn danger" onClick={() => removeAddress(a)}>
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {editing !== null && (
            <form className="pf-form" onSubmit={saveAddress} noValidate>
              <div>
                <label htmlFor="pf-addr-label">Name</label>
                <input
                  id="pf-addr-label"
                  className="pf-input"
                  placeholder="e.g. Home, Office"
                  value={form.label}
                  onChange={(e) => setForm((prev) => ({ ...prev, label: e.target.value }))}
                  maxLength={40}
                />
              </div>

              <div>
                <label htmlFor="pf-addr-text">Full address</label>
                <textarea
                  id="pf-addr-text"
                  className="pf-input"
                  rows={3}
                  placeholder="Street, barangay, city"
                  value={form.address}
                  onChange={(e) => setForm((prev) => ({ ...prev, address: e.target.value }))}
                  maxLength={250}
                />
              </div>

              <label className="pf-check">
                <input
                  type="checkbox"
                  checked={form.is_default}
                  disabled={editingDefault}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, is_default: e.target.checked }))
                  }
                />
                Make this my default address
              </label>

              {addrError && (
                <p className="pf-error" role="alert">
                  {addrError}
                </p>
              )}

              <div className="pf-actions">
                <button type="button" className="pf-btn" onClick={cancelForm}>
                  Cancel
                </button>
                <button type="submit" className="pf-btn solid" disabled={saving}>
                  {saving ? "Saving..." : "Save address"}
                </button>
              </div>
            </form>
          )}

          {editing === null && addresses.length < MAX_ADDRESSES && (
            <button type="button" className="pf-btn solid pf-add" onClick={startAdd}>
              + Add address
            </button>
          )}
        </div>
      );
    }

    if (key === "payment") {
      return (
        <div className="pf-history">
          <p className="pf-sub">How you can pay</p>
          <ul>
            {PAYMENT_METHODS.map((m) => (
              <li key={m.value}>
                <div>
                  <b>{m.label}</b>
                  <small>{methodNote(m.value)}</small>
                </div>
              </li>
            ))}
          </ul>

          <p className="pf-sub">Your payments</p>
          {bookings.length === 0 ? (
            <p className="pf-empty">No payments yet.</p>
          ) : (
            <ul>
              {bookings.map((b) => (
                <li key={b.id}>
                  <div>
                    <b>
                      Booking #{b.id} • {b.type}
                    </b>
                    <small>
                      {b.payment_method
                        ? paymentLabel(b.payment_method) || "Payment method saved"
                        : "Payment method not chosen"}
                      {b.payment_reference ? ` • Ref ${b.payment_reference}` : ""}
                    </small>
                  </div>

                  <div className="pf-history-right">
                    <span>
                      {b.downpayment_amount === null ? "—" : money(b.downpayment_amount)}
                    </span>
                    <em
                      className={`pf-pill ${
                        b.downpayment_status === "paid" ? "pf-confirmed" : "pf-pending"
                      }`}
                    >
                      {b.downpayment_status === "paid" ? "Paid" : "Unpaid"}
                    </em>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <p className="pf-hint">
            The downpayment is {DOWNPAYMENT_PERCENT}% of your total. We never ask for or store
            your card details on this website.
          </p>
        </div>
      );
    }

    if (key === "notifications") {
      return (
        <div className="pf-history">
          {notifications.length === 0 ? (
            <p className="pf-empty">No updates yet. They'll appear here once you book.</p>
          ) : (
            <ul>
              {notifications.map((n) => (
                <li key={n.key} className={`pf-n-${n.tone}`}>
                  <div>
                    <b>{n.title}</b>
                    <small>{n.text}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (key === "help") {
      return (
        <div className="pf-panel">
          <p className="pf-sub">Contact us</p>

          <p className="pf-line">
            <Svg size={15}>
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
            </Svg>
            {PHONES.map((p, i) => (
              <span key={p.href}>
                {i > 0 && " | "}
                <a className="pf-link" href={p.href}>
                  {p.label}
                </a>
              </span>
            ))}
          </p>

          <p className="pf-line">
            <Svg size={15}>
              <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
              <circle cx="12" cy="10" r="3" />
            </Svg>
            {SHOP_ADDRESS}
          </p>

          <p className="pf-sub">Common questions</p>
          <div className="pf-stack">
            {FAQ.map((item) => (
              <details className="pf-faq" key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </div>
      );
    }

    if (key === "terms") {
      return (
        <div className="pf-panel pf-terms">
          <h4>Terms of service</h4>
          <ul className="pf-bullets">
            <li>Bookings can't be made for the same day.</li>
            <li>
              Bookings on the same day must start at least {GAP_HOURS} hours apart. A start time
              is only held for you once your booking is saved.
            </li>
            <li>
              The total is the package price per head multiplied by your number of guests. The
              dishes you choose must follow the package you selected.
            </li>
            <li>
              A {DOWNPAYMENT_PERCENT}% downpayment is required. Your booking is confirmed once we
              receive it, and the balance is settled with our team.
            </li>
            <li>
              You can change your number of guests while the booking is pending and before the
              downpayment is received. After that, please contact us.
            </li>
            <li>
              Transportation is free within 10 km of our location. Outside that, extra charges
              apply and our team will confirm them with you.
            </li>
            <li>
              Cancellations are handled by our team. Please contact us as early as possible.
            </li>
          </ul>

          <h4>Privacy</h4>
          <ul className="pf-bullets">
            <li>
              We keep your name, email, phone number, saved addresses and booking details so we
              can run your account and your events.
            </li>
            <li>
              Only our staff can see this information, and we use it to contact you about your
              bookings. We don't sell it.
            </li>
            <li>Your password is stored in a protected form, never as plain text.</li>
            <li>We never ask for or store your card details on this website.</li>
            <li>
              You can see your details on this page. To correct or remove your information, please
              contact us.
            </li>
          </ul>
        </div>
      );
    }

    return null;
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

            <div>
              <h1>{profile.name}</h1>
              {profile.memberSince && <p>Member since {profile.memberSince}</p>}
            </div>
          </div>

          <hr />

          <ul className="pf-contact">
            <li>
              <Svg size={15}>
                <rect width="20" height="16" x="2" y="4" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
              </Svg>
              {profile.email}
            </li>
            {profile.phone && (
              <li>
                <Svg size={15}>
                  <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
                </Svg>
                {profile.phone}
              </li>
            )}
          </ul>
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
                  onClick={() => toggleRow(row.key)}
                  aria-expanded={open}
                >
                  <span>{row.label}</span>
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
        .pf-avatar {
          display: grid;
          place-items: center;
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
        }
        .pf-contact svg {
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

        /* Panels that open under a row */
        .pf-history,
        .pf-panel {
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
        .pf-history li {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          padding: 12px 14px;
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #1a1a1a;
        }
        .pf-history b {
          display: block;
          font-size: 13px;
        }
        .pf-history small {
          display: block;
          margin-top: 2px;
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
        .pf-empty {
          margin: 10px 0 0;
          text-align: center;
          color: #9a9a9a;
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

        .pf-sub {
          margin: 16px 0 8px;
          font-size: 11px;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #9a9a9a;
        }
        .pf-sub:first-child {
          margin-top: 8px;
        }
        .pf-hint {
          margin: 14px 0 0;
          font-size: 11px;
          color: #9a9a9a;
        }

        /* Buttons, pills and forms inside the panels */
        .pf-actions {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 6px;
        }
        .pf-btn {
          padding: 6px 12px;
          border: 1px solid #66551e;
          border-radius: 6px;
          background: #1a170a;
          color: #d6b335;
          font: inherit;
          font-size: 11px;
          cursor: pointer;
          transition: filter 0.2s;
        }
        .pf-btn:hover {
          filter: brightness(1.2);
        }
        .pf-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .pf-btn.solid {
          border-color: #d6b335;
          background: #d6b335;
          color: #111;
          font-weight: 600;
        }
        .pf-btn.danger {
          border-color: #5a2424;
          background: #2a1212;
          color: #f06a6a;
        }
        .pf-add {
          margin-top: 12px;
        }
        .pf-default {
          margin-left: 8px;
          padding: 2px 8px;
          border-radius: 999px;
          background: #3b3410;
          color: #d6b335;
          font-size: 10px;
          font-weight: 400;
        }
        .pf-form {
          display: flex;
          flex-direction: column;
          gap: 12px;
          margin-top: 12px;
          padding: 14px;
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #1a1a1a;
        }
        .pf-form label {
          display: block;
          margin-bottom: 4px;
          font-size: 12px;
          color: #9a9a9a;
        }
        .pf-input {
          box-sizing: border-box;
          width: 100%;
          padding: 10px 12px;
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #0b0b0b;
          color: #ececec;
          font: inherit;
          color-scheme: dark;
        }
        .pf-input:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: 1px;
        }
        .pf-form .pf-check {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 0;
          color: #cfcfcf;
        }
        .pf-error {
          margin: 10px 0 0;
          padding: 8px 12px;
          border: 1px solid #693232;
          border-radius: 8px;
          background: #291414;
          color: #ffaaaa;
          font-size: 12px;
        }

        /* Notification tones */
        .pf-history li.pf-n-good { border-left: 3px solid #86d97a; }
        .pf-history li.pf-n-warn { border-left: 3px solid #e6c84a; }
        .pf-history li.pf-n-info { border-left: 3px solid #8dbbe8; }
        .pf-history li.pf-n-bad { border-left: 3px solid #e88d8d; }

        /* Help and terms */
        .pf-line {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 8px 0;
          font-size: 13px;
          color: #cfcfcf;
        }
        .pf-line svg {
          flex-shrink: 0;
          color: #9a9a9a;
        }
        .pf-link {
          color: #d6b335;
          text-decoration: none;
        }
        .pf-link:hover {
          text-decoration: underline;
        }
        .pf-stack {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }
        .pf-faq {
          border: 1px solid #2d2d2d;
          border-radius: 8px;
          background: #1a1a1a;
        }
        .pf-faq summary {
          padding: 12px 14px;
          font-size: 13px;
          list-style: none;
          cursor: pointer;
        }
        .pf-faq summary::-webkit-details-marker {
          display: none;
        }
        .pf-faq[open] summary {
          color: #d6b335;
        }
        .pf-faq p {
          margin: 0;
          padding: 0 14px 14px;
          font-size: 12px;
          line-height: 1.6;
          color: #bdbdbd;
        }
        .pf-terms h4 {
          margin: 16px 0 6px;
          font-size: 13px;
          color: #d6b335;
        }
        .pf-terms h4:first-child {
          margin-top: 8px;
        }
        .pf-bullets {
          margin: 0;
          padding-left: 18px;
          font-size: 12px;
          line-height: 1.7;
          color: #bdbdbd;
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
          .pf-history li { flex-direction: column; align-items: flex-start; }
          .pf-actions { justify-content: flex-start; }
        }
      `}</style>
    </main>
  );
}
import { useEffect, useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { sql } from "../../lib/db";
import { getCustomerUser } from "../../lib/customerAuth";
import { toList, validateSelection } from "../../lib/packageRules";
import { BOOKING_TYPES, requestApi } from "../../lib/bookingsClient";
import {
  AHEAD_MESSAGE,
  DOWNPAYMENT_PERCENT,
  PAYMENT_NOTE,
  downpaymentOf,
  MAX_GUESTS,
  MIN_GUESTS,
  GAP_HOURS,
  TIME_SLOTS,
  earliestBookingDate,
  formatDateLong,
  formatTime,
  peso,
  tooClose,
} from "../../lib/bookingRules";
import {
  GCASH_NAME,
  GCASH_NUMBER,
  PAYMENT_ADDRESS,
  PAYMENT_METHODS,
  paymentLabel,
  validPaymentReference,
} from "../../lib/paymentMethods";

export async function getServerSideProps({ req, res, query }) {
  res.setHeader("Cache-Control", "private, no-store");

  // Only logged-in customers can see this page
  const user = await getCustomerUser(req);
  if (!user) {
    return { redirect: { destination: "/Authentication/login", permanent: false } };
  }

  const packageId = Number(query.package);
  const toPackages = { redirect: { destination: "/users/package", permanent: false } };
  if (!Number.isInteger(packageId) || packageId < 1) return toPackages;

  const toMenu = {
    redirect: { destination: `/users/menu?package=${packageId}`, permanent: false },
  };

  const ids = String(query.items || "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);

  try {
    const found = await sql`
      SELECT id, name, price, items FROM catering_packages WHERE id = ${packageId}
    `;
    if (found.length === 0) return toPackages;
    const pkg = found[0];

    const rows = await sql`
      SELECT mi.id, mi.name, mc.name AS category_name
        FROM menu_items mi
        JOIN menu_categories mc ON mc.id = mi.category_id
       ORDER BY mc.name ASC, mi.id ASC
    `;

    // The dishes must match what the package allows, otherwise go back and choose again
    const picked = validateSelection(toList(pkg.items), rows, ids);
    if (!picked.ok) return toMenu;

    // The customer's saved addresses (empty if none or the table is missing)
    let savedAddresses = [];
    try {
      const addr = await sql`
        SELECT id, label, address, is_default
          FROM customer_addresses
         WHERE user_id = ${user.id}
         ORDER BY is_default DESC, id DESC
      `;
      savedAddresses = addr.map((a) => ({
        id: Number(a.id),
        label: String(a.label),
        address: String(a.address),
        is_default: Boolean(a.is_default),
      }));
    } catch (err) {
      console.error("booking addresses error:", err);
    }

    return {
      props: {
        pkg: { id: Number(pkg.id), name: String(pkg.name), price: Number(pkg.price) },
        chosen: picked.chosen,
        itemIds: picked.chosen.map((c) => c.id),
        customerName: user.name || "",
        savedAddresses,
      },
    };
  } catch (err) {
    console.error("booking page error:", err);
    return toPackages;
  }
}

export default function BookingDetails({
  pkg,
  chosen,
  itemIds,
  customerName,
  savedAddresses = [],
}) {
  const [form, setForm] = useState({
    guests: "",
    date: "",
    time: "",
    type: "",
    venue: savedAddresses.find((a) => a.is_default)?.address || "",
    notes: "",
    payment_method: "",
    payment_reference: "",
  });
  const [blocked, setBlocked] = useState([]); // start times already booked that day
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(null);

  const setField = (field) => (e) => {
    setError("");
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
  };

  // Look up the times that are already taken whenever the date changes
  useEffect(() => {
    if (!form.date) {
      setBlocked([]);
      return undefined;
    }

    let cancelled = false;
    setChecking(true);

    requestApi(`/api/users/availability?date=${encodeURIComponent(form.date)}`)
      .then((data) => {
        if (cancelled) return;
        const times = Array.isArray(data.times) ? data.times : [];

        setBlocked(times);
        // forget the chosen time if it is no longer free on this date
        setForm((prev) =>
          prev.time && times.some((t) => tooClose(t, prev.time)) ? { ...prev, time: "" } : prev
        );
      })
      .catch(() => {
        if (!cancelled) setBlocked([]);
      })
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [form.date]);

  const guests = Number(form.guests);
  const guestsOk = Number.isInteger(guests) && guests >= MIN_GUESTS && guests <= MAX_GUESTS;
  const total = guestsOk ? pkg.price * guests : null;

  const dpAmount = total !== null ? downpaymentOf(total) : null;
  const dpText =
    dpAmount !== null
      ? `your ${peso(dpAmount)} downpayment`
      : `your ${DOWNPAYMENT_PERCENT}% downpayment`;

  async function submit(event) {
    event.preventDefault();
    setError("");

    if (!guestsOk) {
      setError(`Please enter how many guests (${MIN_GUESTS} to ${MAX_GUESTS}).`);
      return;
    }
    if (!form.date) {
      setError("Please choose the event date.");
      return;
    }
    // a date can also be typed by hand, so check it again here
    if (form.date < earliestBookingDate()) {
      setError(AHEAD_MESSAGE);
      return;
    }
    if (!form.time) {
      setError("Please choose a start time.");
      return;
    }
    if (!form.type.trim()) {
      setError("Please enter the type of event.");
      return;
    }
    if (!form.venue.trim()) {
      setError("Please enter the venue or address.");
      return;
    }
    if (!form.payment_method) {
      setError("Please choose a payment method.");
      return;
    }
    if (
      form.payment_method === "gcash" &&
      form.payment_reference.trim() &&
      !validPaymentReference(form.payment_reference)
    ) {
      setError("That GCash reference number doesn't look right. Check it and try again.");
      return;
    }

    setSubmitting(true);

    try {
      const booking = await requestApi("/api/users/bookings", "POST", {
        package_id: pkg.id,
        items: itemIds,
        guests,
        date: form.date,
        time: form.time,
        type: form.type.trim(),
        venue: form.venue.trim(),
        notes: form.notes.trim(),
        payment_method: form.payment_method,
        payment_reference:
          form.payment_method === "gcash" ? form.payment_reference.trim() : "",
      });

      setDone(booking);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err.message || "We couldn't save your booking. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  // Dishes grouped by section for the summary
  const bySection = chosen.reduce((acc, item) => {
    acc[item.section] = [...(acc[item.section] || []), item.name];
    return acc;
  }, {});

  if (done) {
    return (
      <main className="bk-page">
        <Head>
          <title>{`Booking sent | Dorothy's Kitchen`}</title>
        </Head>

        <div className="bk-wrap">
          <section className="bk-done" aria-live="polite">
            <span className="bk-done-icon" aria-hidden="true">✓</span>
            <h1>Booking sent!</h1>
            <p className="bk-done-text">
              Thank you{customerName ? `, ${customerName.split(" ")[0]}` : ""}. Your booking is{" "}
              <b>pending</b> until our team confirms it.
            </p>

            <dl className="bk-done-list">
              <div><dt>Booking</dt><dd>#{done.id}</dd></div>
              <div><dt>Package</dt><dd>{done.package_name}</dd></div>
              <div><dt>Date</dt><dd>{formatDateLong(done.date)}</dd></div>
              <div><dt>Start time</dt><dd>{formatTime(done.time)}</dd></div>
              <div><dt>Guests</dt><dd>{done.guests}</dd></div>
              <div>
                <dt>Payment</dt>
                <dd>{paymentLabel(done.payment_method || form.payment_method)}</dd>
              </div>
              <div><dt>Venue</dt><dd>{done.venue}</dd></div>
              <div className="bk-total-row"><dt>Total</dt><dd>{peso(done.amount)}</dd></div>
              <div className="bk-total-row">
                <dt>Downpayment ({DOWNPAYMENT_PERCENT}%)</dt>
                <dd>{peso(done.downpayment_amount)}</dd>
              </div>
              <div>
                <dt>Balance</dt>
                <dd>{peso(Math.round((done.amount - done.downpayment_amount) * 100) / 100)}</dd>
              </div>
            </dl>

            <p className="bk-pay">{PAYMENT_NOTE}</p>

            <p className="bk-note">
              You can change the number of guests until your downpayment is received.
            </p>

            <div className="bk-done-actions">
              <Link href="/users/my-bookings" className="bk-btn">View my bookings</Link>
              <Link href="/" className="bk-btn ghost">Back to home</Link>
            </div>
          </section>
        </div>

        <BookingStyles />
      </main>
    );
  }

  return (
    <main className="bk-page">
      <Head>
        <title>{`Booking Details | Dorothy's Kitchen`}</title>
      </Head>

      <div className="bk-wrap">
        <Link
          href={`/users/menu?package=${pkg.id}`}
          className="bk-back"
          aria-label="Back to menu"
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="19" x2="5" y1="12" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
        </Link>

        <h1 className="bk-title">Booking Details</h1>

        <div className="bk-layout">
          <form className="bk-form" onSubmit={submit} noValidate>
            <div className="bk-field">
              <label htmlFor="bk-guests">Number of guests</label>
              <input
                id="bk-guests"
                type="number"
                inputMode="numeric"
                min={MIN_GUESTS}
                max={MAX_GUESTS}
                step="1"
                placeholder="e.g. 50"
                value={form.guests}
                onChange={setField("guests")}
              />
            </div>

            <div className="bk-row">
              <div className="bk-field">
                <label htmlFor="bk-date">Event date</label>
                <input
                  id="bk-date"
                  type="date"
                  min={earliestBookingDate()}
                  value={form.date}
                  onChange={setField("date")}
                />
              </div>

              <div className="bk-field">
                <label htmlFor="bk-time">Start time</label>
                <select
                  id="bk-time"
                  value={form.time}
                  onChange={setField("time")}
                  disabled={!form.date}
                >
                  <option value="">{form.date ? "Select a time" : "Choose a date first"}</option>

                  {TIME_SLOTS.map((slot) => {
                    const taken = blocked.some((t) => tooClose(t, slot));

                    return (
                      <option key={slot} value={slot} disabled={taken}>
                        {formatTime(slot)}
                        {taken ? " (not available)" : ""}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <p className="bk-help">
              {checking
                ? "Checking available times..."
                : `Bookings start from ${formatDateLong(earliestBookingDate())}, there are no same-day bookings. We also need ${GAP_HOURS} hours between bookings on the same day, so some times may be unavailable.`}
            </p>

            <div className="bk-field">
              <label htmlFor="bk-type">Type of event</label>
              <input
                id="bk-type"
                list="bk-types"
                placeholder="e.g. Birthday Party"
                value={form.type}
                onChange={setField("type")}
                maxLength={100}
              />
              <datalist id="bk-types">
                {BOOKING_TYPES.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>

            {savedAddresses.length > 0 && (
              <div className="bk-field">
                <label htmlFor="bk-saved">Saved addresses</label>
                <select
                  id="bk-saved"
                  value=""
                  onChange={(e) => {
                    const a = savedAddresses.find((x) => String(x.id) === e.target.value);
                    if (a) setForm((prev) => ({ ...prev, venue: a.address }));
                  }}
                >
                  <option value="">Choose a saved address</option>
                  {savedAddresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                      {a.is_default ? " (default)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="bk-field">
              <label htmlFor="bk-venue">Venue / address</label>
              <input
                id="bk-venue"
                placeholder="Where will the event be?"
                value={form.venue}
                onChange={setField("venue")}
                maxLength={250}
              />
            </div>

            <div className="bk-field">
              <label htmlFor="bk-notes">Notes (optional)</label>
              <textarea
                id="bk-notes"
                rows={3}
                placeholder="Special requests, allergies..."
                value={form.notes}
                onChange={setField("notes")}
                maxLength={1000}
              />
            </div>

            <fieldset className="bk-methods">
              <legend>Payment method</legend>

              <div className="bk-method-list">
                {PAYMENT_METHODS.map((m) => (
                  <label
                    key={m.value}
                    className={`bk-method${form.payment_method === m.value ? " on" : ""}`}
                  >
                    <input
                      type="radio"
                      name="payment_method"
                      value={m.value}
                      checked={form.payment_method === m.value}
                      onChange={setField("payment_method")}
                    />
                    <span>{m.label}</span>
                  </label>
                ))}
              </div>

              {form.payment_method === "cash" && (
                <p className="bk-method-hint">
                  Pay {dpText} in cash at our location ({PAYMENT_ADDRESS}). Your booking is
                  confirmed once we receive it.
                </p>
              )}

              {form.payment_method === "debit_card" && (
                <p className="bk-method-hint">
                  Pay {dpText} by debit card at our location ({PAYMENT_ADDRESS}). We never collect
                  card details on this website.
                </p>
              )}

              {form.payment_method === "gcash" && (
                <>
                  <p className="bk-method-hint">
                    {GCASH_NUMBER
                      ? `Send ${dpText} to GCash number ${GCASH_NUMBER}${
                          GCASH_NAME ? ` (${GCASH_NAME})` : ""
                        }.`
                      : `Our team will message you the GCash details so you can send ${dpText}.`}
                  </p>

                  <div className="bk-field">
                    <label htmlFor="bk-ref">GCash reference number (optional)</label>
                    <input
                      id="bk-ref"
                      placeholder="Add it once you've paid"
                      value={form.payment_reference}
                      onChange={setField("payment_reference")}
                      maxLength={40}
                    />
                  </div>
                </>
              )}
            </fieldset>

            {error && (
              <p className="bk-error" role="alert">
                {error}
              </p>
            )}

            <button type="submit" className="bk-btn wide" disabled={submitting}>
              {submitting ? "Sending..." : "Confirm booking"}
            </button>
          </form>

          <aside className="bk-summary" aria-label="Booking summary">
            <h2>Summary</h2>

            <p className="bk-pkg-name">{pkg.name}</p>
            <p className="bk-pkg-price">
              {peso(pkg.price)} <span>per head</span>
            </p>

            <div className="bk-calc">
              <span>
                {peso(pkg.price)} × {guestsOk ? guests : "—"} guest{guests === 1 ? "" : "s"}
              </span>
              <b>{total !== null ? peso(total) : "—"}</b>
            </div>

            <div className="bk-total">
              <span>Total</span>
              <b>{total !== null ? peso(total) : "Enter guests"}</b>
            </div>

            <div className="bk-dp">
              <div>
                <span>Downpayment ({DOWNPAYMENT_PERCENT}%)</span>
                <b>{total !== null ? peso(downpaymentOf(total)) : "—"}</b>
              </div>
              <div>
                <span>Balance</span>
                <b>
                  {total !== null
                    ? peso(Math.round((total - downpaymentOf(total)) * 100) / 100)
                    : "—"}
                </b>
              </div>
              <div>
                <span>Payment</span>
                <b>{paymentLabel(form.payment_method) || "—"}</b>
              </div>
            </div>

            <h3>Your dishes</h3>
            <ul className="bk-dishes">
              {Object.entries(bySection).map(([section, names]) => (
                <li key={section}>
                  <span>{section}</span>
                  <b>{names.join(", ")}</b>
                </li>
              ))}
            </ul>

            <p className="bk-note">
              Your booking is confirmed once your {DOWNPAYMENT_PERCENT}% downpayment is received.
            </p>

            <p className="bk-note">
              Transportation is free within 10 km. Outside that, extra charges apply and our team
              will confirm them with you.
            </p>
          </aside>
        </div>
      </div>

      <BookingStyles />
    </main>
  );
}

function BookingStyles() {
  return (
    <style jsx global>{`
      .bk-page {
        min-height: 100vh;
        padding: 36px 20px 64px;
        background: #000;
        color: #ececec;
        font: 14px/1.45 "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
      }
      .bk-wrap {
        max-width: 960px;
        margin: 0 auto;
      }
      .bk-back {
        display: inline-grid;
        place-items: center;
        width: 40px;
        height: 40px;
        border-radius: 10px;
        color: #fff;
        transition: background-color 0.2s;
      }
      .bk-back:hover {
        background: #1f1f1f;
      }
      .bk-title {
        margin: 8px 0 28px;
        text-align: center;
        font-size: 26px;
        font-weight: 500;
        color: #d6b335;
      }
      .bk-layout {
        display: grid;
        grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
        gap: 24px;
        align-items: start;
      }
      .bk-form,
      .bk-summary {
        padding: 24px;
        border: 1px solid #2d2d2d;
        border-radius: 14px;
        background: #121212;
      }
      .bk-summary {
        position: sticky;
        top: 24px;
        border-color: #66551e;
      }
      .bk-form {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .bk-row {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 14px;
      }
      .bk-field {
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 0;
      }
      .bk-field label {
        font-size: 12px;
        color: #9a9a9a;
      }
      .bk-field input,
      .bk-field select,
      .bk-field textarea {
        box-sizing: border-box;
        width: 100%;
        padding: 11px 14px;
        border: 1px solid #2d2d2d;
        border-radius: 8px;
        background: #0b0b0b;
        color: #ececec;
        font: inherit;
        color-scheme: dark;
      }
      .bk-field textarea {
        resize: vertical;
      }
      .bk-field input:focus-visible,
      .bk-field select:focus-visible,
      .bk-field textarea:focus-visible {
        outline: 2px solid #d6b335;
        outline-offset: 1px;
      }
      .bk-field select:disabled {
        opacity: 0.5;
      }
      .bk-help {
        margin: -6px 0 0;
        font-size: 11px;
        color: #9a9a9a;
      }
      .bk-error {
        margin: 0;
        padding: 10px 14px;
        border: 1px solid #693232;
        border-radius: 8px;
        background: #291414;
        color: #ffaaaa;
        font-size: 13px;
      }
      .bk-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 12px 24px;
        border: 1px solid #d6b335;
        border-radius: 8px;
        background: #d6b335;
        color: #111;
        font: inherit;
        font-weight: 600;
        text-decoration: none;
        cursor: pointer;
        transition: filter 0.2s, transform 0.15s, background-color 0.2s;
      }
      .bk-btn:hover {
        filter: brightness(1.08);
      }
      .bk-btn:active {
        transform: scale(0.98);
      }
      .bk-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .bk-btn.wide {
        width: 100%;
        margin-top: 4px;
      }
      .bk-btn.ghost {
        background: transparent;
        color: #d6b335;
      }
      .bk-btn:focus-visible,
      .bk-back:focus-visible {
        outline: 2px solid #d6b335;
        outline-offset: 2px;
      }

      /* Summary */
      .bk-summary h2 {
        margin: 0 0 12px;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: #9a9a9a;
      }
      .bk-summary h3 {
        margin: 22px 0 10px;
        font-size: 13px;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: #9a9a9a;
      }
      .bk-pkg-name {
        margin: 0;
        font-size: 22px;
        font-weight: 600;
        color: #d6b335;
      }
      .bk-pkg-price {
        margin: 2px 0 0;
        font-size: 16px;
        font-weight: 600;
      }
      .bk-pkg-price span {
        font-size: 11px;
        font-weight: 400;
        color: #9a9a9a;
      }
      .bk-calc,
      .bk-total {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      .bk-calc {
        margin-top: 18px;
        padding-top: 14px;
        border-top: 1px solid #2d2d2d;
        font-size: 13px;
        color: #bdbdbd;
      }
      .bk-total {
        margin-top: 10px;
        padding: 12px 14px;
        border-radius: 10px;
        background: #1a170a;
        font-size: 15px;
      }
      .bk-total b {
        color: #d6b335;
        font-size: 18px;
      }
      .bk-dp {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 12px;
        font-size: 13px;
      }
      .bk-dp div {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      .bk-dp span {
        color: #bdbdbd;
      }
      .bk-pay {
        margin: 20px 0 0;
        padding: 12px 14px;
        border: 1px solid #66551e;
        border-radius: 10px;
        background: #1a170a;
        font-size: 12px;
        line-height: 1.6;
        color: #e6c84a;
      }
      .bk-dishes {
        display: flex;
        flex-direction: column;
        gap: 10px;
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .bk-dishes li {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 12px;
      }
      .bk-dishes li span {
        font-size: 10px;
        letter-spacing: 0.06em;
        color: #9a9a9a;
      }
      .bk-dishes li b {
        font-weight: 500;
      }
      .bk-note {
        margin: 18px 0 0;
        font-size: 11px;
        color: #9a9a9a;
      }

      /* Done */
      .bk-done {
        max-width: 480px;
        margin: 48px auto 0;
        padding: 32px 28px;
        border: 1px solid #66551e;
        border-radius: 16px;
        background: #121212;
        text-align: center;
      }
      .bk-done-icon {
        display: inline-grid;
        place-items: center;
        width: 54px;
        height: 54px;
        border-radius: 50%;
        background: #d6b335;
        color: #111;
        font-size: 26px;
        font-weight: 700;
      }
      .bk-done h1 {
        margin: 16px 0 8px;
        font-size: 24px;
        font-weight: 600;
        color: #d6b335;
      }
      .bk-done-text {
        margin: 0;
        color: #ececec;
      }
      .bk-done-list {
        margin: 24px 0 0;
        padding: 0;
        text-align: left;
      }
      .bk-done-list div {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        padding: 10px 0;
        border-bottom: 1px solid #2d2d2d;
        font-size: 13px;
      }
      .bk-done-list dt {
        color: #9a9a9a;
      }
      .bk-done-list dd {
        margin: 0;
        text-align: right;
        overflow-wrap: anywhere;
      }
      .bk-done-list .bk-total-row dd {
        color: #d6b335;
        font-size: 16px;
        font-weight: 600;
      }
      .bk-done-actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: center;
        gap: 10px;
        margin-top: 24px;
      }

      /* Payment method */
      .bk-methods {
        min-width: 0;
        margin: 0;
        padding: 0;
        border: 0;
      }
      .bk-methods legend {
        margin-bottom: 8px;
        padding: 0;
        font-size: 12px;
        color: #9a9a9a;
      }
      .bk-method-list {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 10px;
      }
      .bk-method {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 12px 8px;
        border: 1px solid #2d2d2d;
        border-radius: 8px;
        background: #0b0b0b;
        font-size: 13px;
        cursor: pointer;
        transition: border-color 0.2s, background-color 0.2s, color 0.2s;
      }
      .bk-method input {
        position: absolute;
        inset: 0;
        opacity: 0;
        cursor: pointer;
      }
      .bk-method:hover {
        border-color: #66551e;
      }
      .bk-method.on {
        border-color: #d6b335;
        background: #1a170a;
        color: #d6b335;
        font-weight: 600;
      }
      .bk-method:focus-within {
        outline: 2px solid #d6b335;
        outline-offset: 2px;
      }
      .bk-method-hint {
        margin: 12px 0 0;
        padding: 10px 12px;
        border-radius: 8px;
        background: #1a170a;
        font-size: 12px;
        line-height: 1.5;
        color: #e6c84a;
      }
      .bk-methods .bk-field {
        margin-top: 12px;
      }

      @media (max-width: 800px) {
        .bk-layout {
          grid-template-columns: 1fr;
        }
        .bk-summary {
          position: static;
          order: -1;
        }
      }
      @media (max-width: 480px) {
        .bk-row {
          grid-template-columns: 1fr;
        }
        .bk-form,
        .bk-summary {
          padding: 18px;
        }
        .bk-method-list {
          grid-template-columns: 1fr;
        }
      }
    `}</style>
  );
}
import { useEffect, useMemo, useState } from "react";
import s from "../styles/StaffLayout.module.css";
import { BOOKING_TYPES, STATUSES, money, requestApi } from "../lib/bookingsClient";
import { GAP_HOURS, TIME_SLOTS, formatTime } from "../lib/bookingRules";
import { PAYMENT_VALUES, paymentLabel, validPaymentReference } from "../lib/paymentMethods";

const emptyForm = {
  customer_id: "",
  package_id: "",
  date: "",
  time: "",
  type: "",
  guests: "",
  amount: "",
  status: "pending",
  venue: "",
  payment_method: "",
  payment_reference: "",
  notes: "",
};

const emptyCustomer = { name: "", email: "", phone: "" };

// "18:00:00" or "18:00" -> "18:00"
const hhmm = (value) => (value ? String(value).slice(0, 5) : "");

// Read the date and time of a booking whichever way the API names them
const dateOf = (b) => String(b.date ?? b.event_date ?? "").slice(0, 10);
const timeOf = (b) => hhmm(b.time ?? b.event_time);

// Same rule the server uses: two bookings must start at least GAP_HOURS apart
const minutes = (t) => {
  const [h, m] = String(t).split(":");
  return Number(h) * 60 + Number(m || 0);
};
const tooClose = (a, b) => Math.abs(minutes(a) - minutes(b)) < GAP_HOURS * 60;

// Use with a key so it resets when switching booking:
// <BookingForm key={editing?.id ?? "new"} booking={editing} ... />
export default function BookingForm({
  booking,
  bookings = [], // optional: used until the latest list has been loaded
  customers,
  packages = [],
  saving,
  onSave,
  onCancel,
  onCreateCustomer,
}) {
  const [form, setForm] = useState(() =>
    booking
      ? {
          customer_id: String(booking.customer_id),
          package_id: booking.package_id ? String(booking.package_id) : "",
          date: booking.date,
          time: timeOf(booking),
          type: booking.type,
          guests: String(booking.guests),
          amount: String(booking.amount ?? ""),
          status: booking.status,
          venue: booking.venue || "",
          payment_method: booking.payment_method || "",
          payment_reference: booking.payment_reference || "",
          notes: booking.notes || "",
        }
      : emptyForm
  );
  const [newCustomer, setNewCustomer] = useState(emptyCustomer);
  // When editing, the saved amount is kept; a hint offers the computed amount instead
  const [amountTouched, setAmountTouched] = useState(Boolean(booking));
  const [error, setError] = useState("");
  const [latest, setLatest] = useState(null); // freshest list of bookings from the server
  const [checking, setChecking] = useState(false);

  const addingCustomer = form.customer_id === "new";
  const idPrefix = booking ? `edit-${booking.id}` : "new";

  const selectedPackage = packages.find(
    (p) => String(p.id) === form.package_id
  );
  // The package was removed from the menu after this booking was made
  const missingPackage =
    form.package_id && !selectedPackage && booking?.package_name;

  const guestsNumber = Number(form.guests);
  const computed =
    selectedPackage && Number.isInteger(guestsNumber) && guestsNumber > 0
      ? Number(selectedPackage.price) * guestsNumber
      : null;

  // Start times already booked on a date (cancelled bookings and this booking itself don't count)
  function takenTimes(list, date) {
    if (!date) return [];

    return list
      .filter(
        (b) =>
          dateOf(b) === date &&
          b.status !== "cancelled" &&
          timeOf(b) &&
          b.id !== booking?.id
      )
      .map(timeOf);
  }

  // Whenever the date changes, load the latest bookings so the taken times are up to date
  useEffect(() => {
    if (!form.date) return undefined;

    const date = form.date;
    let cancelled = false;
    setChecking(true);

    requestApi("/api/staff/bookings")
      .then((list) => {
        if (cancelled || !Array.isArray(list)) return;
        setLatest(list);

        // forget the chosen time if it turned out to be taken
        const taken = takenTimes(list, date);
        setForm((prev) =>
          prev.date === date && prev.time && taken.some((t) => tooClose(t, prev.time))
            ? { ...prev, time: "" }
            : prev
        );
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChecking(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.date]);

  const source = latest ?? bookings;

  const blocked = useMemo(
    () => takenTimes(source, form.date),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [source, form.date, booking?.id]
  );

  // A saved time that is not in the usual list is still shown so it isn't lost
  const timeOptions =
    form.time && !TIME_SLOTS.includes(form.time)
      ? [form.time, ...TIME_SLOTS]
      : TIME_SLOTS;

  const setField = (field) => (e) =>
    setForm((prev) => ({ ...prev, [field]: e.target.value }));

  const setCustomerField = (field) => (e) =>
    setNewCustomer((prev) => ({ ...prev, [field]: e.target.value }));

  // New date: forget the chosen time if that time is already taken on the new date
  function changeDate(e) {
    const date = e.target.value;
    const taken = takenTimes(source, date);

    setForm((prev) => ({
      ...prev,
      date,
      time:
        prev.time && taken.some((t) => tooClose(t, prev.time)) ? "" : prev.time,
    }));
  }

  function amountFor(packageId, guests) {
    const pkg = packages.find((p) => String(p.id) === packageId);
    const g = Number(guests);

    if (!pkg || !Number.isInteger(g) || g < 1) return null;
    return String(Number(pkg.price) * g);
  }

  // Package or guests changed: recompute the amount unless it was typed by hand
  function changePackage(e) {
    const packageId = e.target.value;

    setForm((prev) => {
      const next = { ...prev, package_id: packageId };
      const auto = amountFor(packageId, prev.guests);

      if (!amountTouched && auto !== null) next.amount = auto;
      return next;
    });
  }

  function changeGuests(e) {
    const guests = e.target.value;

    setForm((prev) => {
      const next = { ...prev, guests };
      const auto = amountFor(prev.package_id, guests);

      if (!amountTouched && auto !== null) next.amount = auto;
      return next;
    });
  }

  function changeAmount(e) {
    setAmountTouched(true);
    setForm((prev) => ({ ...prev, amount: e.target.value }));
  }

  function useComputedAmount() {
    if (computed === null) return;
    setAmountTouched(false);
    setForm((prev) => ({ ...prev, amount: String(computed) }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");

    if (addingCustomer && !newCustomer.name.trim()) {
      setError("Please enter the customer's name.");
      return;
    }

    if (!addingCustomer && !form.customer_id) {
      setError("Please choose a customer.");
      return;
    }

    if (!form.date) {
      setError("Please choose the event date.");
      return;
    }

    if (!form.time) {
      setError("Please choose a start time.");
      return;
    }

    if (blocked.some((t) => tooClose(t, form.time))) {
      setError(
        `That start time is too close to another booking. We need ${GAP_HOURS} hours between bookings on the same day.`
      );
      return;
    }

    if (!form.type.trim()) {
      setError("Please enter the event type.");
      return;
    }

    const guests = Number(form.guests);
    if (!Number.isInteger(guests) || guests < 1) {
      setError("Guests must be a whole number of at least 1.");
      return;
    }

    const amount = Number(form.amount || 0);
    if (!Number.isFinite(amount) || amount < 0) {
      setError("Please enter a valid, non-negative amount.");
      return;
    }

    const reference = form.payment_reference.trim();
    if (form.payment_method === "gcash" && reference && !validPaymentReference(reference)) {
      setError("That GCash reference number doesn't look right.");
      return;
    }

    let customerId = Number(form.customer_id);

    if (addingCustomer) {
      const created = await onCreateCustomer({
        name: newCustomer.name.trim(),
        email: newCustomer.email.trim(),
        phone: newCustomer.phone.trim(),
      });

      if (!created) return;

      // If the booking fails to save, retrying will not create a duplicate customer.
      customerId = created.id;
      setForm((prev) => ({ ...prev, customer_id: String(created.id) }));
      setNewCustomer(emptyCustomer);
    }

    await onSave(
      {
        customer_id: customerId,
        package_id: form.package_id ? Number(form.package_id) : null,
        package_name: form.package_id
          ? selectedPackage?.name || booking?.package_name || ""
          : "",
        date: form.date,
        time: form.time,
        type: form.type.trim(),
        guests,
        amount,
        status: form.status,
        venue: form.venue.trim(),
        payment_method: form.payment_method,
        payment_reference: form.payment_method === "gcash" ? reference : "",
        notes: form.notes.trim(),
      },
      booking?.id
    );
  }

  return (
    <form className={s.formCard} onSubmit={submit}>
      <h3>{booking ? `Edit booking #${booking.id}` : "New booking"}</h3>

      {error && (
        <div className={s.messageError} role="alert">
          {error}
        </div>
      )}

      <div className={s.formGrid3}>
        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-customer`}>
            Customer
          </label>

          <select
            id={`${idPrefix}-customer`}
            className={s.input}
            value={form.customer_id}
            onChange={setField("customer_id")}
          >
            <option value="">Select a customer</option>
            <option value="new">+ New customer</option>

            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-date`}>
            Event date
          </label>

          <input
            id={`${idPrefix}-date`}
            className={s.input}
            type="date"
            value={form.date}
            onChange={changeDate}
          />
        </div>

        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-time`}>
            Start time
          </label>

          <select
            id={`${idPrefix}-time`}
            className={s.input}
            value={form.time}
            onChange={setField("time")}
            disabled={!form.date}
          >
            <option value="">
              {form.date ? "Select a time" : "Choose a date first"}
            </option>

            {timeOptions.map((slot) => {
              const taken = blocked.some((t) => tooClose(t, slot));

              return (
                <option key={slot} value={slot} disabled={taken}>
                  {formatTime(slot)}
                  {taken ? " (not available)" : ""}
                </option>
              );
            })}
          </select>

          {form.date && (
            <span className={s.amountHint}>
              {checking
                ? "Checking available times..."
                : blocked.length > 0
                  ? `Already booked: ${[...blocked].sort().map(formatTime).join(", ")}. Bookings need ${GAP_HOURS} hours between them.`
                  : "No other bookings on this date."}
            </span>
          )}
        </div>
      </div>

      {addingCustomer && (
        <div className={s.formGrid3}>
          <div className={s.formField}>
            <label className={s.formLabel} htmlFor={`${idPrefix}-cname`}>
              Customer name
            </label>

            <input
              id={`${idPrefix}-cname`}
              className={s.input}
              placeholder="e.g. Maria Santos"
              value={newCustomer.name}
              onChange={setCustomerField("name")}
              maxLength={120}
            />
          </div>

          <div className={s.formField}>
            <label className={s.formLabel} htmlFor={`${idPrefix}-cemail`}>
              Email (optional)
            </label>

            <input
              id={`${idPrefix}-cemail`}
              className={s.input}
              type="email"
              placeholder="name@example.com"
              value={newCustomer.email}
              onChange={setCustomerField("email")}
              maxLength={150}
            />
          </div>

          <div className={s.formField}>
            <label className={s.formLabel} htmlFor={`${idPrefix}-cphone`}>
              Phone (optional)
            </label>

            <input
              id={`${idPrefix}-cphone`}
              className={s.input}
              type="tel"
              placeholder="09XX XXX XXXX"
              value={newCustomer.phone}
              onChange={setCustomerField("phone")}
              maxLength={30}
            />
          </div>
        </div>
      )}

      <div className={s.formGrid3}>
        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-type`}>
            Event type
          </label>

          <input
            id={`${idPrefix}-type`}
            className={s.input}
            list={`${idPrefix}-types`}
            placeholder="e.g. Wedding"
            value={form.type}
            onChange={setField("type")}
            maxLength={100}
          />

          <datalist id={`${idPrefix}-types`}>
            {BOOKING_TYPES.map((type) => (
              <option key={type} value={type} />
            ))}
          </datalist>
        </div>

        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-package`}>
            Catering package
          </label>

          <select
            id={`${idPrefix}-package`}
            className={s.input}
            value={form.package_id}
            onChange={changePackage}
          >
            <option value="">No package (custom)</option>

            {missingPackage && (
              <option value={form.package_id}>
                {booking.package_name} (no longer on the menu)
              </option>
            )}

            {packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {money(p.price)}/head
              </option>
            ))}
          </select>
        </div>

        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-guests`}>
            Guests
          </label>

          <input
            id={`${idPrefix}-guests`}
            className={s.input}
            type="number"
            min="1"
            step="1"
            placeholder="50"
            value={form.guests}
            onChange={changeGuests}
          />
        </div>
      </div>

      <div className={s.formGrid3}>
        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-amount`}>
            Amount (₱)
          </label>

          <input
            id={`${idPrefix}-amount`}
            className={s.input}
            type="number"
            min="0"
            step="0.01"
            placeholder="19000"
            value={form.amount}
            onChange={changeAmount}
          />

          {computed !== null && (
            <span className={s.amountHint}>
              {money(selectedPackage.price)} × {guestsNumber} guest
              {guestsNumber === 1 ? "" : "s"} = {money(computed)}
              {Number(form.amount || 0) !== computed && (
                <>
                  {" "}
                  <button
                    type="button"
                    className={s.link}
                    onClick={useComputedAmount}
                  >
                    Use this amount
                  </button>
                </>
              )}
            </span>
          )}
        </div>

        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-status`}>
            Status
          </label>

          <select
            id={`${idPrefix}-status`}
            className={s.input}
            value={form.status}
            onChange={setField("status")}
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status.charAt(0).toUpperCase() + status.slice(1)}
              </option>
            ))}
          </select>
        </div>

        <div className={s.formField}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-method`}>
            Payment method
          </label>

          <select
            id={`${idPrefix}-method`}
            className={s.input}
            value={form.payment_method}
            onChange={setField("payment_method")}
          >
            <option value="">Select a method (optional)</option>

            {PAYMENT_VALUES.map((method) => (
              <option key={method} value={method}>
                {paymentLabel(method)}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className={s.formGrid3}>
        <div className={s.formField} style={{ gridColumn: "span 2" }}>
          <label className={s.formLabel} htmlFor={`${idPrefix}-venue`}>
            Venue / address
          </label>

          <input
            id={`${idPrefix}-venue`}
            className={s.input}
            placeholder="Where will the event be?"
            value={form.venue}
            onChange={setField("venue")}
            maxLength={250}
          />
        </div>

        {form.payment_method === "gcash" && (
          <div className={s.formField}>
            <label className={s.formLabel} htmlFor={`${idPrefix}-reference`}>
              GCash reference no. (optional)
            </label>

            <input
              id={`${idPrefix}-reference`}
              className={s.input}
              placeholder="e.g. 1234 567 890123"
              value={form.payment_reference}
              onChange={setField("payment_reference")}
              maxLength={40}
            />
          </div>
        )}
      </div>

      <label className={s.formLabel} htmlFor={`${idPrefix}-notes`}>
        Notes (optional)
      </label>

      <textarea
        id={`${idPrefix}-notes`}
        className={s.menuTextarea}
        rows={3}
        placeholder="Venue, special requests, allergies..."
        value={form.notes}
        onChange={setField("notes")}
      />

      <div className={s.formActions}>
        <button type="button" className={s.secondaryBtn} onClick={onCancel}>
          Cancel
        </button>

        <button type="submit" className={s.btn} disabled={saving}>
          {saving ? "Saving..." : booking ? "Save changes" : "Add booking"}
        </button>
      </div>
    </form>
  );
}
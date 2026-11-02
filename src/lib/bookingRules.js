// Shared by the customer pages and the customer booking API.

// Two bookings on the same day need at least this many hours between their start times
export const GAP_HOURS = 5;
export const GAP_MINUTES = GAP_HOURS * 60;

// How many days ahead a customer must book. 1 = no same-day bookings (earliest is tomorrow).
export const MIN_DAYS_AHEAD = 1;

// Share of the total that the customer pays first to hold the booking
export const DOWNPAYMENT_RATE = 0.5;
export const DOWNPAYMENT_PERCENT = Math.round(DOWNPAYMENT_RATE * 100);
export const downpaymentOf = (total) =>
  Math.round(Number(total) * DOWNPAYMENT_RATE * 100) / 100;

// Shown to the customer after booking. Edit this text when you have your payment details.
export const PAYMENT_NOTE =
  "Please settle your downpayment with our team: 0910 556 0400 | 0915 532 9298. Your booking is confirmed once we receive it.";

// Number of guests allowed in one booking
export const MIN_GUESTS = 1;
export const MAX_GUESTS = 1000;

const pad = (n) => String(n).padStart(2, "0");

// Start times a customer can pick: 8:00 AM to 9:00 PM, every 30 minutes
export const TIME_SLOTS = (() => {
  const slots = [];
  for (let m = 8 * 60; m <= 21 * 60; m += 30) {
    slots.push(`${pad(Math.floor(m / 60))}:${pad(m % 60)}`);
  }
  return slots;
})();

export function toMinutes(time) {
  const [h, m] = String(time).slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

// true when two start times are less than GAP_HOURS apart
export const tooClose = (a, b) => Math.abs(toMinutes(a) - toMinutes(b)) < GAP_MINUTES;

export function formatTime(time) {
  const minutes = toMinutes(time);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;

  return `${h % 12 || 12}:${pad(m)} ${h >= 12 ? "PM" : "AM"}`;
}

// "Today" in the Philippines (UTC+8), whatever time zone the server runs in
export function todayInPH() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// The first date a customer is allowed to book (Philippine time)
export function earliestBookingDate() {
  return new Date(Date.now() + (8 + 24 * MIN_DAYS_AHEAD) * 3600 * 1000)
    .toISOString()
    .slice(0, 10);
}

export const AHEAD_MESSAGE =
  MIN_DAYS_AHEAD === 1
    ? "Same-day bookings aren't available. Please choose tomorrow or a later date."
    : `Please book at least ${MIN_DAYS_AHEAD} days ahead. Choose a later date.`;

export function formatDateLong(iso) {
  const [y, m, d] = iso.split("-").map(Number);

  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

export const peso = (n) => `₱${Number(n || 0).toLocaleString("en-PH")}`;

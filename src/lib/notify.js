import { pool } from "./bookingsDb";
import { formatDateLong, peso } from "./bookingRules";

// A notification must never make the real action fail, so every function here
// catches its own errors (for example if the table has not been created yet).

export async function notifyUser(userId, { bookingId = null, title, body = "" }) {
  try {
    await pool.query(
      `INSERT INTO user_notifications (user_id, booking_id, title, body)
       VALUES ($1, $2, $3, $4)`,
      [Number(userId), bookingId, title, body]
    );
  } catch (err) {
    console.error("notifyUser failed:", err.message);
  }
}

// Staff change a booking: tell the customer's account about it.
// before / after: { status, downpayment_status } and after also has
// id, customer_id, date, downpayment_amount.
export async function notifyBookingChange(before, after) {
  try {
    const messages = [];

    if (before.status !== after.status) {
      if (after.status === "confirmed") {
        messages.push({
          title: "Booking confirmed",
          body: `Your booking #${after.id} on ${formatDateLong(after.date)} is confirmed. We look forward to serving you!`,
        });
      } else if (after.status === "cancelled") {
        messages.push({
          title: "Booking cancelled",
          body: `Your booking #${after.id} on ${formatDateLong(after.date)} was cancelled. Please contact us if you have any questions.`,
        });
      } else if (after.status === "completed") {
        messages.push({
          title: "Thank you!",
          body: `Your booking #${after.id} is complete. Thank you for choosing Dorothy's Kitchen.`,
        });
      }
    }

    if (before.downpayment_status !== "paid" && after.downpayment_status === "paid") {
      messages.push({
        title: "Downpayment received",
        body: `We received your downpayment of ${peso(after.downpayment_amount)} for booking #${after.id}.`,
      });
    }

    if (messages.length === 0) return;

    // The booking belongs to a customer record; the account is matched by email
    const found = await pool.query(
      `SELECT u.id
         FROM users u
         JOIN customers c ON lower(c.email) = lower(u.email)
        WHERE c.id = $1
        LIMIT 1`,
      [after.customer_id]
    );
    if (!found.rows[0]) return;

    for (const message of messages) {
      await notifyUser(found.rows[0].id, { bookingId: after.id, ...message });
    }
  } catch (err) {
    console.error("notifyBookingChange failed:", err.message);
  }
}
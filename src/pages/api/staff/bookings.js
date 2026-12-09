import { pool } from "../../../lib/bookingsDb";
import { requireStaff } from "../../../lib/auth";
import { GAP_HOURS, downpaymentOf, formatTime } from "../../../lib/bookingRules";
import { PAYMENT_VALUES, validPaymentReference } from "../../../lib/paymentMethods";

const STATUSES = ["pending", "confirmed", "completed", "cancelled"];

const SELECT = `
  SELECT
    b.id,
    b.customer_id,
    c.name  AS customer_name,
    c.email AS customer_email,
    COALESCE(NULLIF(c.phone, ''), u.phone) AS customer_phone,
    to_char(b.event_date, 'YYYY-MM-DD') AS date,
    to_char(b.event_time, 'HH24:MI') AS time,
    b.event_type AS type,
    b.guests,
    b.status,
    b.amount::float AS amount,
    COALESCE(b.notes, '') AS notes,
    b.package_id,
    COALESCE(b.package_name, '') AS package_name,
    COALESCE(b.venue, '') AS venue,
    b.downpayment_amount::float AS downpayment_amount,
    fn_booking_balance(b.id)::float AS balance,
    COALESCE(b.downpayment_status, 'unpaid') AS downpayment_status,
    b.payment_method,
    COALESCE(b.payment_reference, '') AS payment_reference,
    COALESCE(
      (SELECT json_agg(json_build_object('name', bi.item_name, 'section', bi.section) ORDER BY bi.id)
         FROM booking_items bi
        WHERE bi.booking_id = b.id),
      '[]'::json
    ) AS items
  FROM bookings b
  JOIN customers c ON c.id = b.customer_id
  LEFT JOIN users u ON lower(u.email) = lower(c.email)
`;

class SlotError extends Error {}
class InputError extends Error {}

function validate(body, requirePackage = false) {
  const customerId = Number(body.customer_id);
  const date = String(body.date || "");
  const time = body.time ? String(body.time).slice(0, 5) : "";
  const type = String(body.type || "").trim();
  const guests = Number(body.guests);
  const amount = Number(body.amount || 0);
  const status = body.status || "pending";
  const notes = String(body.notes || "").trim();
  const packageId =
    body.package_id === null || body.package_id === "" || body.package_id === undefined
      ? null
      : Number(body.package_id);
  const packageName = String(body.package_name || "").trim().slice(0, 150);

  // optional: when the venue is not sent (for example a status-only change) the saved one stays
  const venue =
    body.venue === undefined || body.venue === null
      ? null
      : String(body.venue).trim().slice(0, 250);

  // optional: only sent when staff marks the downpayment as received (or not)
  const downpaymentStatus =
    body.downpayment_status === "paid" || body.downpayment_status === "unpaid"
      ? body.downpayment_status
      : null;

  // optional: when it isn't sent, the saved payment method stays as it is
  const paymentMethod = body.payment_method ? String(body.payment_method) : null;
  const referenceRaw =
    paymentMethod === "gcash" ? String(body.payment_reference || "").trim() : "";

  if (!Number.isInteger(customerId) || customerId <= 0) {
    return { error: "Please choose a customer." };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { error: "Please enter a valid event date." };
  }
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    return { error: "Please enter a valid start time." };
  }
  if (!type) {
    return { error: "Please enter the event type." };
  }
  if (!Number.isInteger(guests) || guests < 1) {
    return { error: "Guests must be a whole number of at least 1." };
  }
  if (!Number.isFinite(amount) || amount < 0) {
    return { error: "Please enter a valid, non-negative amount." };
  }
  if (!STATUSES.includes(status)) {
    return { error: "Invalid status." };
  }
  if (packageId !== null && (!Number.isInteger(packageId) || packageId <= 0)) {
    return { error: "Invalid package." };
  }
  if (requirePackage && packageId === null) {
    return { error: "Please choose a catering package." };
  }
  if (paymentMethod !== null && !PAYMENT_VALUES.includes(paymentMethod)) {
    return { error: "Invalid payment method." };
  }
  if (referenceRaw && !validPaymentReference(referenceRaw)) {
    return { error: "That GCash reference number doesn't look right." };
  }

  return {
    value: {
      customerId,
      date,
      time,
      type,
      guests,
      amount,
      status,
      notes,
      venue,
      packageId,
      packageName: packageId === null ? "" : packageName,
      downpaymentStatus,
      paymentMethod,
      paymentReference: referenceRaw || null,
    },
  };
}

// Runs `work` in a transaction. The lock is the same one the customer booking uses,
// so a staff booking and a customer booking for the same date can't grab the same slot.
async function transaction(work, lockText) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (lockText) {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [lockText]);
    }
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// The closest active booking that starts less than GAP_HOURS from this time
async function findConflict(client, date, time, ignoreId) {
  const { rows } = await client.query(
    `SELECT b.id, c.name AS customer_name, to_char(b.event_time, 'HH24:MI') AS time
       FROM bookings b
       JOIN customers c ON c.id = b.customer_id
      WHERE b.status <> 'cancelled'
        AND b.id <> $3
        AND ABS(EXTRACT(EPOCH FROM ((b.event_date + b.event_time) - ($1::date + $2::time))))
            < ($4::int * 3600)
      ORDER BY ABS(EXTRACT(EPOCH FROM ((b.event_date + b.event_time) - ($1::date + $2::time)))) ASC
      LIMIT 1`,
    [date, time, ignoreId, GAP_HOURS]
  );
  return rows[0] || null;
}

function slotError(clash) {
  return new SlotError(
    `That time is too close to booking #${clash.id} (${clash.customer_name} at ${formatTime(clash.time)}). ` +
      `Bookings need to start at least ${GAP_HOURS} hours apart.`
  );
}

export default async function handler(req, res) {
  if (!requireStaff(req, res)) return;

  try {
    if (req.method === "GET") {
      const { rows } = await pool.query(
        `${SELECT} ORDER BY b.event_date ASC, b.event_time ASC NULLS LAST, b.id ASC`
      );
      return res.status(200).json(rows);
    }

    if (req.method === "POST") {
      // A new booking must have a catering package and a start time
      const { error, value } = validate(req.body || {}, true);
      if (error) return res.status(400).json({ message: error });
      if (!value.time) {
        return res.status(400).json({ message: "Please choose a start time." });
      }

      const newId = await transaction(async (client) => {
        if (value.status !== "cancelled") {
          const clash = await findConflict(client, value.date, value.time, 0);
          if (clash) throw slotError(clash);
        }

        const created = await client.query(
          `INSERT INTO bookings
             (customer_id, event_date, event_time, event_type, guests, status, amount, notes,
              package_id, package_name, payment_method, payment_reference,
              downpayment_amount, downpayment_status, venue)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           RETURNING id`,
          [
            value.customerId,
            value.date,
            value.time,
            value.type,
            value.guests,
            value.status,
            value.amount,
            value.notes || null,
            value.packageId,
            value.packageName || null,
            value.paymentMethod,
            value.paymentReference,
            downpaymentOf(value.amount),
            value.downpaymentStatus || "unpaid",
            value.venue || null,
          ]
        );
        return created.rows[0].id;
      }, `booking-date-${value.date}`);

      const { rows } = await pool.query(`${SELECT} WHERE b.id = $1`, [newId]);
      return res.status(201).json(rows[0]);
    }

    if (req.method === "PUT") {
      const id = Number(req.body?.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "Booking id is required." });
      }

      const { error, value } = validate(req.body || {});
      if (error) return res.status(400).json({ message: error });

      const found = await transaction(async (client) => {
        const current = await client.query(
          `SELECT to_char(event_date, 'YYYY-MM-DD') AS date,
                  to_char(event_time, 'HH24:MI') AS time,
                  status,
                  package_id,
                  COALESCE(downpayment_status, 'unpaid') AS downpayment_status
             FROM bookings WHERE id = $1`,
          [id]
        );
        if (current.rowCount === 0) return false;

        const old = current.rows[0];

        // A booking that has a package can't lose it. Older bookings made before
        // this rule can stay without one (so their status can still be changed).
        if (value.packageId === null && old.package_id !== null) {
          throw new InputError("Please choose a catering package.");
        }

        // The booking status follows the downpayment:
        //   marked paid   -> a pending booking becomes confirmed
        //   marked unpaid -> a confirmed booking goes back to pending
        // Completed and cancelled bookings are left alone, and so is a request
        // that is also changing the status on purpose.
        let status = value.status;
        if (
          value.downpaymentStatus &&
          value.downpaymentStatus !== old.downpayment_status &&
          value.status === old.status
        ) {
          if (value.downpaymentStatus === "paid" && old.status === "pending") {
            status = "confirmed";
          } else if (value.downpaymentStatus === "unpaid" && old.status === "confirmed") {
            status = "pending";
          }
        }

        const time = value.time || old.time; // a status-only change keeps the old time

        // Only check when the slot actually changes, so old bookings that already
        // overlap can still have their status changed
        const slotChanged =
          old.date !== value.date || old.time !== time || old.status === "cancelled";

        if (status !== "cancelled" && slotChanged) {
          const clash = await findConflict(client, value.date, time, id);
          if (clash) throw slotError(clash);
        }

        await client.query(
          `UPDATE bookings
              SET customer_id  = $1,
                  event_date   = $2,
                  event_time   = $3,
                  event_type   = $4,
                  guests       = $5,
                  status       = $6,
                  amount       = $7,
                  notes        = $8,
                  package_id   = $9,
                  package_name = $10,
                  venue        = COALESCE($16::text, venue),
                  payment_method = COALESCE($11::text, payment_method),
                  payment_reference = CASE
                    WHEN $11::text IS NULL THEN payment_reference
                    ELSE $12::text
                  END,
                  downpayment_amount = CASE
                    WHEN COALESCE($14::text, downpayment_status) = 'paid'
                      THEN COALESCE(downpayment_amount, $13::numeric)
                    ELSE $13::numeric
                  END,
                  downpayment_status = COALESCE($14::text, downpayment_status)
            WHERE id = $15`,
          [
            value.customerId,
            value.date,
            time,
            value.type,
            value.guests,
            status,
            value.amount,
            value.notes || null,
            value.packageId,
            value.packageName || null,
            value.paymentMethod,
            value.paymentReference,
            downpaymentOf(value.amount),
            value.downpaymentStatus,
            id,
            value.venue,
          ]
        );
        return true;
      }, `booking-date-${value.date}`);

      if (!found) {
        return res.status(404).json({ message: "Booking not found." });
      }

      const { rows } = await pool.query(`${SELECT} WHERE b.id = $1`, [id]);
      return res.status(200).json(rows[0]);
    }

    if (req.method === "DELETE") {
      const id = Number(req.query.id);
      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({ message: "Booking id is required." });
      }

      const result = await transaction(async (client) => {
        const current = await client.query(
          "SELECT status, customer_id FROM bookings WHERE id = $1 FOR UPDATE",
          [id]
        );
        if (current.rowCount === 0) return null;

        // Active bookings can't be deleted
        if (["pending", "confirmed"].includes(current.rows[0].status)) {
          throw new InputError(
            "Pending and confirmed bookings can't be deleted. Mark it as cancelled or completed first."
          );
        }

        await client.query("DELETE FROM booking_items WHERE booking_id = $1", [id]);
        await client.query("DELETE FROM bookings WHERE id = $1", [id]);

        // Remove the customer too, but only if this was their last booking
        const removed = await client.query(
          `DELETE FROM customers c
            WHERE c.id = $1
              AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.customer_id = c.id)
            RETURNING c.id`,
          [current.rows[0].customer_id]
        );

        return { customerDeleted: removed.rowCount > 0 };
      });

      if (!result) {
        return res.status(404).json({ message: "Booking not found." });
      }

      return res.status(200).json({ ok: true, customerDeleted: result.customerDeleted });
    }

    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).json({ message: "Method not allowed." });
  } catch (err) {
    if (err instanceof SlotError) {
      return res.status(409).json({ message: err.message });
    }
    if (err instanceof InputError) {
      return res.status(400).json({ message: err.message });
    }
    if (err.code === "23503") {
      const isPackage = String(err.constraint || "").includes("package");
      return res.status(400).json({
        message: isPackage
          ? "The selected package does not exist."
          : "The selected customer does not exist.",
      });
    }
    console.error("bookings API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}
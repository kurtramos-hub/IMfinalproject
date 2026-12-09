import { pool } from "../../../lib/bookingsDb";
import { getCustomerUser } from "../../../lib/customerAuth";
import { toList, validateSelection } from "../../../lib/packageRules";
import { notifyUser } from "../../../lib/notify";
import {
  AHEAD_MESSAGE,
  CUSTOMER_CANCEL_STATUSES,
  GAP_HOURS,
  MAX_GUESTS,
  MIN_GUESTS,
  DOWNPAYMENT_PERCENT,
  TIME_SLOTS,
  downpaymentOf,
  earliestBookingDate,
  formatDateLong,
  peso,
} from "../../../lib/bookingRules";

const MENU_SQL = `
  SELECT mi.id, mi.name, mc.name AS category_name
    FROM menu_items mi
    JOIN menu_categories mc ON mc.id = mi.category_id
   ORDER BY mc.name ASC, mi.id ASC
`;

const SELECT_MINE = `
  SELECT
    b.id,
    to_char(b.event_date, 'YYYY-MM-DD') AS date,
    to_char(b.event_time, 'HH24:MI')    AS time,
    b.event_type AS type,
    b.guests,
    b.status,
    b.amount::float AS amount,
    b.downpayment_amount::float AS downpayment_amount,
    COALESCE(b.downpayment_status, 'unpaid') AS downpayment_status,
    COALESCE(b.package_name, '') AS package_name,
    COALESCE(b.venue, '')        AS venue,
    COALESCE(b.notes, '')        AS notes,
    COALESCE(
      (SELECT json_agg(json_build_object('name', bi.item_name, 'section', bi.section) ORDER BY bi.id)
         FROM booking_items bi
        WHERE bi.booking_id = b.id),
      '[]'::json
    ) AS items
  FROM bookings b
  JOIN customers c ON c.id = b.customer_id
`;

function checkBasics(body) {
  const guests = Number(body.guests);

  if (!Number.isInteger(guests) || guests < MIN_GUESTS || guests > MAX_GUESTS) {
    return { error: `Guests must be a whole number from ${MIN_GUESTS} to ${MAX_GUESTS}.` };
  }

  return { guests };
}

async function findOrCreateCustomer(client, user) {
  const email = String(user.email || "").trim();
  if (!email) throw new Error("Your account has no email address.");

  const found = await client.query(
    "SELECT id FROM customers WHERE lower(email) = lower($1) ORDER BY id LIMIT 1",
    [email]
  );
  if (found.rows[0]) return found.rows[0].id;

  const created = await client.query(
    "INSERT INTO customers (name, email) VALUES ($1, $2) RETURNING id",
    [String(user.name || email).trim(), email]
  );
  return created.rows[0].id;
}

export default async function handler(req, res) {
  const user = await getCustomerUser(req);
  if (!user) {
    return res.status(401).json({ message: "Please log in first." });
  }

  res.setHeader("Cache-Control", "private, no-store");

  try {
    // ---------- My bookings ----------
    if (req.method === "GET") {
      const { rows } = await pool.query(
        `${SELECT_MINE}
          WHERE lower(c.email) = lower($1)
          ORDER BY b.event_date DESC, b.event_time DESC NULLS LAST, b.id DESC`,
        [String(user.email || "")]
      );
      return res.status(200).json(rows);
    }

    // ---------- New booking ----------
    if (req.method === "POST") {
      const body = req.body || {};

      const basics = checkBasics(body);
      if (basics.error) return res.status(400).json({ message: basics.error });
      const { guests } = basics;

      const packageId = Number(body.package_id);
      const date = String(body.date || "");
      const time = String(body.time || "");
      const type = String(body.type || "").trim();
      const venue = String(body.venue || "").trim();
      const notes = String(body.notes || "").trim().slice(0, 1000);
      const ids = Array.isArray(body.items) ? body.items.map(Number) : [];

      if (!Number.isInteger(packageId) || packageId < 1) {
        return res.status(400).json({ message: "Please choose a package." });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ message: "Please choose the event date." });
      }
      if (date < earliestBookingDate()) {
        return res.status(400).json({ message: AHEAD_MESSAGE });
      }
      if (!TIME_SLOTS.includes(time)) {
        return res.status(400).json({ message: "Please choose a start time." });
      }
      if (!type || type.length > 100) {
        return res.status(400).json({ message: "Please enter the type of event." });
      }
      if (!venue || venue.length > 250) {
        return res.status(400).json({ message: "Please enter the venue or address." });
      }

      // The price always comes from the database, never from the browser
      const pkgResult = await pool.query(
        "SELECT id, name, price, items FROM catering_packages WHERE id = $1",
        [packageId]
      );
      const pkg = pkgResult.rows[0];
      if (!pkg) return res.status(404).json({ message: "That package no longer exists." });

      const menuRows = (await pool.query(MENU_SQL)).rows;
      const picked = validateSelection(toList(pkg.items), menuRows, ids);
      if (!picked.ok) return res.status(400).json({ message: picked.error });

      const perHead = Number(pkg.price);
      const amount = Math.round(perHead * guests * 100) / 100;

      const client = await pool.connect();

      try {
        await client.query("BEGIN");

        // Two people booking the same day at the same moment must not both get in
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`booking-date-${date}`]);

        const conflict = await client.query(
          `SELECT 1
             FROM bookings
            WHERE event_date = $1
              AND status <> 'cancelled'
              AND event_time IS NOT NULL
              AND ABS(EXTRACT(EPOCH FROM (event_time - $2::time))) < $3::int
            LIMIT 1`,
          [date, time, GAP_HOURS * 3600]
        );

        if (conflict.rowCount > 0) {
          await client.query("ROLLBACK");
          return res.status(409).json({
            message: `That time is too close to another booking. We need ${GAP_HOURS} hours between bookings on the same day, so please choose another time or date.`,
          });
        }

        const customerId = await findOrCreateCustomer(client, user);

        const created = await client.query(
          `INSERT INTO bookings
             (customer_id, event_date, event_time, event_type, guests, status,
              amount, notes, package_id, package_name, venue, price_per_head,
              downpayment_amount, downpayment_status)
           VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7, $8, $9, $10, $11, $12, 'unpaid')
           RETURNING id`,
          [
            customerId,
            date,
            time,
            type,
            guests,
            amount,
            notes || null,
            pkg.id,
            pkg.name,
            venue,
            perHead,
            downpaymentOf(amount),
          ]
        );
        const bookingId = created.rows[0].id;

        for (const item of picked.chosen) {
          await client.query(
            `INSERT INTO booking_items (booking_id, menu_item_id, item_name, section)
             VALUES ($1, $2, $3, $4)`,
            [bookingId, item.id, item.name, item.section]
          );
        }

        await client.query("COMMIT");

        const { rows } = await pool.query(`${SELECT_MINE} WHERE b.id = $1`, [bookingId]);

        await notifyUser(user.id, {
          bookingId,
          title: "Booking received",
          body: `We received your booking #${bookingId}. Please settle your ${DOWNPAYMENT_PERCENT}% downpayment of ${peso(downpaymentOf(amount))} so we can confirm it.`,
        });

        return res.status(201).json(rows[0]);
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }

    // ---------- Change guests (only while the booking is still pending) ----------
    if (req.method === "PUT") {
      const body = req.body || {};
      const id = Number(body.id);

      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ message: "Booking id is required." });
      }

      // ----- Cancel a booking -----
      if (body.action === "cancel") {
        const found = await pool.query(
          `SELECT b.id, b.status, b.downpayment_status, to_char(b.event_date, 'YYYY-MM-DD') AS date
             FROM bookings b
             JOIN customers c ON c.id = b.customer_id
            WHERE b.id = $1 AND lower(c.email) = lower($2)`,
          [id, String(user.email || "")]
        );
        const booking = found.rows[0];

        if (!booking) return res.status(404).json({ message: "Booking not found." });

        if (booking.status === "cancelled") {
          return res.status(400).json({ message: "This booking is already cancelled." });
        }

        if (
          !CUSTOMER_CANCEL_STATUSES.includes(booking.status) ||
          booking.downpayment_status === "paid"
        ) {
          return res.status(403).json({
            message:
              "This booking can't be cancelled online anymore because it is already confirmed or the downpayment was received. Please contact us.",
          });
        }

        // "AND status = $2": two quick clicks, or a staff change at the same moment, can't clash
        const cancelled = await pool.query(
          "UPDATE bookings SET status = 'cancelled' WHERE id = $1 AND status = $2",
          [id, booking.status]
        );
        if (cancelled.rowCount === 0) {
          return res.status(409).json({ message: "This booking was just updated. Please refresh the page." });
        }

        await notifyUser(user.id, {
          bookingId: id,
          title: "Booking cancelled",
          body: `You cancelled booking #${id} on ${formatDateLong(booking.date)}.`,
        });

        const { rows } = await pool.query(`${SELECT_MINE} WHERE b.id = $1`, [id]);
        return res.status(200).json(rows[0]);
      }

      const basics = checkBasics(body);
      if (basics.error) return res.status(400).json({ message: basics.error });
      const { guests } = basics;

      const found = await pool.query(
        `SELECT b.id, b.status, b.guests, b.amount, b.price_per_head, b.downpayment_status
           FROM bookings b
           JOIN customers c ON c.id = b.customer_id
          WHERE b.id = $1 AND lower(c.email) = lower($2)`,
        [id, String(user.email || "")]
      );
      const booking = found.rows[0];

      if (!booking) return res.status(404).json({ message: "Booking not found." });

      if (booking.status !== "pending") {
        return res.status(403).json({
          message:
            "This booking is already confirmed, so the number of guests can't be changed here. Please contact us.",
        });
      }

      if (booking.downpayment_status === "paid") {
        return res.status(403).json({
          message:
            "We already received your downpayment, so the number of guests can't be changed here. Please contact us.",
        });
      }

      const perHead =
        booking.price_per_head !== null
          ? Number(booking.price_per_head)
          : Number(booking.amount) / Number(booking.guests);
      const amount = Math.round(perHead * guests * 100) / 100;

      await pool.query(
        "UPDATE bookings SET guests = $1, amount = $2, downpayment_amount = $3 WHERE id = $4",
        [guests, amount, downpaymentOf(amount), id]
      );

      const { rows } = await pool.query(`${SELECT_MINE} WHERE b.id = $1`, [id]);
      return res.status(200).json(rows[0]);
    }

    res.setHeader("Allow", "GET, POST, PUT");
    return res.status(405).json({ message: "Method not allowed." });
  } catch (err) {
    console.error("customer bookings API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}
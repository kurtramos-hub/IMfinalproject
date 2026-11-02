import { pool } from "../../../lib/bookingsDb";
import { getCustomerUser } from "../../../lib/customerAuth";

// Returns only the start times already booked on a date (no personal details),
// so the booking page can grey out times that are too close to another booking.
export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ message: "Method not allowed." });
  }

  const user = await getCustomerUser(req);
  if (!user) {
    return res.status(401).json({ message: "Please log in first." });
  }

  const date = String(req.query.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return res.status(400).json({ message: "Invalid date." });
  }

  try {
    const { rows } = await pool.query(
      `SELECT to_char(event_time, 'HH24:MI') AS time
         FROM bookings
        WHERE event_date = $1
          AND status <> 'cancelled'
          AND event_time IS NOT NULL`,
      [date]
    );

    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).json({ times: rows.map((r) => r.time) });
  } catch (err) {
    console.error("availability API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}


import { pool, requireStaff } from "../../../lib/bookingsDb";

export default async function handler(req, res) {
  if (!requireStaff(req, res)) return;

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ message: "Method not allowed." });
  }

  try {
    const { rows } = await pool.query(`
      SELECT
        fn_count_bookings_by_status('pending')::int AS pending,
        fn_count_bookings_by_status('confirmed')::int AS confirmed,
        fn_count_bookings_by_status('completed')::int AS completed,
        fn_count_bookings_by_status('cancelled')::int AS cancelled
    `);

    return res.status(200).json(rows[0]);
  } catch (err) {
    console.error("dashboard stats API error:", err);
    return res.status(500).json({
      message: "Unable to load dashboard statistics.",
    });
  }
}

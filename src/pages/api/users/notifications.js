import { pool } from "../../../lib/bookingsDb";
import { getCustomerUser } from "../../../lib/customerAuth";

export default async function handler(req, res) {
  const user = await getCustomerUser(req);
  if (!user) return res.status(401).json({ message: "Please log in first." });

  const userId = Number(user.id);
  res.setHeader("Cache-Control", "private, no-store");

  try {
    if (req.method === "GET") {
      const { rows } = await pool.query(
        `SELECT id, booking_id, title, COALESCE(body, '') AS body, is_read, created_at
           FROM user_notifications
          WHERE user_id = $1
          ORDER BY created_at DESC, id DESC
          LIMIT 50`,
        [userId]
      );

      return res.status(200).json({
        unread: rows.filter((n) => !n.is_read).length,
        items: rows.map((n) => ({ ...n, created_at: new Date(n.created_at).toISOString() })),
      });
    }

    if (req.method === "PUT") {
      if (req.body?.all === true) {
        await pool.query("UPDATE user_notifications SET is_read = true WHERE user_id = $1", [userId]);
        return res.status(200).json({ ok: true });
      }

      const id = Number(req.body?.id);
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: "Notification id is required." });

      await pool.query("UPDATE user_notifications SET is_read = true WHERE id = $1 AND user_id = $2", [id, userId]);
      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, PUT");
    return res.status(405).json({ message: "Method not allowed." });
  } catch (err) {
    console.error("notifications API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}
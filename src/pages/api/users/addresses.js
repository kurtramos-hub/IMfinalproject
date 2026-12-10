import { pool } from "../../../lib/bookingsDb";
import { getCustomerUser } from "../../../lib/customerAuth";

const MAX_ADDRESSES = 10;

const LIST_SQL = `
  SELECT id, label, address, is_default
    FROM user_addresses
   WHERE user_id = $1
   ORDER BY is_default DESC, id ASC
`;

function check(body) {
  const label = String(body.label || "").trim();
  const address = String(body.address || "").trim();

  if (!label || label.length > 40) return { error: "Please enter a short name for this address, like Home." };
  if (address.length < 5 || address.length > 250) return { error: "Please enter the full address." };

  return { label, address };
}

async function makeDefault(client, userId, id) {
  await client.query("UPDATE user_addresses SET is_default = (id = $2) WHERE user_id = $1", [userId, id]);
}

export default async function handler(req, res) {
  const user = await getCustomerUser(req);
  if (!user) return res.status(401).json({ message: "Please log in first." });

  const userId = Number(user.id);
  res.setHeader("Cache-Control", "private, no-store");

  try {
    if (req.method === "GET") {
      const { rows } = await pool.query(LIST_SQL, [userId]);
      return res.status(200).json(rows);
    }

    if (req.method === "POST") {
      const input = check(req.body || {});
      if (input.error) return res.status(400).json({ message: input.error });

      const count = await pool.query("SELECT count(*)::int AS n FROM user_addresses WHERE user_id = $1", [userId]);
      if (count.rows[0].n >= MAX_ADDRESSES) {
        return res.status(400).json({ message: `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.` });
      }

      const created = await pool.query(
        "INSERT INTO user_addresses (user_id, label, address, is_default) VALUES ($1, $2, $3, $4) RETURNING id",
        [userId, input.label, input.address, count.rows[0].n === 0]
      );

      return res.status(201).json({ id: created.rows[0].id });
    }

    if (req.method === "PUT") {
      const id = Number(req.body?.id);
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: "Address id is required." });

      const owned = await pool.query("SELECT id FROM user_addresses WHERE id = $1 AND user_id = $2", [id, userId]);
      if (!owned.rows[0]) return res.status(404).json({ message: "Address not found." });

      // Only "make this the default"
      if (req.body.is_default === true && req.body.label === undefined) {
        await makeDefault(pool, userId, id);
        return res.status(200).json({ ok: true });
      }

      const input = check(req.body);
      if (input.error) return res.status(400).json({ message: input.error });

      await pool.query("UPDATE user_addresses SET label = $1, address = $2 WHERE id = $3 AND user_id = $4", [
        input.label,
        input.address,
        id,
        userId,
      ]);
      if (req.body.is_default === true) await makeDefault(pool, userId, id);

      return res.status(200).json({ ok: true });
    }

    if (req.method === "DELETE") {
      const id = Number(req.query.id);
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: "Address id is required." });

      const deleted = await pool.query(
        "DELETE FROM user_addresses WHERE id = $1 AND user_id = $2 RETURNING is_default",
        [id, userId]
      );
      if (deleted.rowCount === 0) return res.status(404).json({ message: "Address not found." });

      // If the default one was deleted, the oldest remaining address becomes the default
      if (deleted.rows[0].is_default) {
        await pool.query(
          `UPDATE user_addresses SET is_default = true
            WHERE id = (SELECT id FROM user_addresses WHERE user_id = $1 ORDER BY id LIMIT 1)`,
          [userId]
        );
      }

      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).json({ message: "Method not allowed." });
  } catch (err) {
    console.error("addresses API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}
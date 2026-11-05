import { sql } from "../../../lib/db";
import { getCustomerUser } from "../../../lib/customerAuth";

const MAX_ADDRESSES = 10;

async function listFor(userId) {
  const rows = await sql`
    SELECT id, label, address, is_default
      FROM customer_addresses
     WHERE user_id = ${userId}
     ORDER BY is_default DESC, id DESC
  `;

  return rows.map((r) => ({
    id: Number(r.id),
    label: String(r.label),
    address: String(r.address),
    is_default: Boolean(r.is_default),
  }));
}

function clean(body) {
  const label = String(body?.label || "").trim();
  const address = String(body?.address || "").trim();

  if (!label || label.length > 40) {
    return { error: "Give the address a short name, like Home or Office." };
  }
  if (address.length < 5 || address.length > 250) {
    return { error: "Please enter the full address." };
  }

  return { value: { label, address, isDefault: body?.is_default === true } };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");

  const user = await getCustomerUser(req);
  if (!user) return res.status(401).json({ message: "Please log in first." });

  const userId = Number(user.id);

  try {
    if (req.method === "GET") {
      return res.status(200).json({ addresses: await listFor(userId) });
    }

    if (req.method === "POST") {
      const { error, value } = clean(req.body);
      if (error) return res.status(400).json({ message: error });

      const count = await sql`
        SELECT COUNT(*)::int AS n FROM customer_addresses WHERE user_id = ${userId}
      `;
      if (count[0].n >= MAX_ADDRESSES) {
        return res.status(400).json({
          message: `You can save up to ${MAX_ADDRESSES} addresses. Delete one first.`,
        });
      }

      // The first address someone saves becomes their default
      const makeDefault = value.isDefault || count[0].n === 0;

      const created = await sql`
        INSERT INTO customer_addresses (user_id, label, address, is_default)
        VALUES (${userId}, ${value.label}, ${value.address}, FALSE)
        RETURNING id
      `;

      if (makeDefault) {
        await sql`
          UPDATE customer_addresses
             SET is_default = (id = ${created[0].id})
           WHERE user_id = ${userId}
        `;
      }

      return res.status(201).json({ addresses: await listFor(userId) });
    }

    if (req.method === "PUT") {
      const id = Number(req.body?.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ message: "Address id is required." });
      }

      const { error, value } = clean(req.body);
      if (error) return res.status(400).json({ message: error });

      // The user_id check means nobody can edit someone else's address
      const updated = await sql`
        UPDATE customer_addresses
           SET label = ${value.label}, address = ${value.address}
         WHERE id = ${id} AND user_id = ${userId}
        RETURNING id
      `;
      if (updated.length === 0) {
        return res.status(404).json({ message: "Address not found." });
      }

      if (value.isDefault) {
        await sql`
          UPDATE customer_addresses
             SET is_default = (id = ${id})
           WHERE user_id = ${userId}
        `;
      }

      return res.status(200).json({ addresses: await listFor(userId) });
    }

    if (req.method === "DELETE") {
      const id = Number(req.query.id);
      if (!Number.isInteger(id) || id < 1) {
        return res.status(400).json({ message: "Address id is required." });
      }

      const removed = await sql`
        DELETE FROM customer_addresses
         WHERE id = ${id} AND user_id = ${userId}
        RETURNING is_default
      `;
      if (removed.length === 0) {
        return res.status(404).json({ message: "Address not found." });
      }

      // If the default was deleted, the newest remaining address takes over
      if (removed[0].is_default) {
        await sql`
          UPDATE customer_addresses
             SET is_default = TRUE
           WHERE id = (
             SELECT id FROM customer_addresses
              WHERE user_id = ${userId}
              ORDER BY id DESC
              LIMIT 1
           )
        `;
      }

      return res.status(200).json({ addresses: await listFor(userId) });
    }

    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).json({ message: "Method not allowed." });
  } catch (err) {
    console.error("addresses API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}
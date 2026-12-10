import { pool } from "../../../lib/bookingsDb";
import { getCustomerUser } from "../../../lib/customerAuth";

const MAX_METHODS = 5;

// The full number is never sent back to the browser, only the last 4 digits
const LIST_SQL = `
  SELECT id, method, bank_name, account_name,
         CASE WHEN account_number IS NULL OR account_number = '' THEN ''
              ELSE right(account_number, 4) END AS last4,
         is_default
    FROM user_payment_methods
   WHERE user_id = $1
   ORDER BY is_default DESC, id ASC
`;

function check(body) {
  const method = String(body.method || "");
  const bankName = String(body.bank_name || "").trim();
  const accountName = String(body.account_name || "").trim();
  const accountNumber = String(body.account_number || "").replace(/[\s-]/g, "");

  if (!["gcash", "bank", "cash"].includes(method)) return { error: "Please choose a payment method." };
  if (method === "cash") return { method, bankName: "", accountName: "", accountNumber: "" };

  if (method === "bank" && (!bankName || bankName.length > 80)) {
    return { error: "Please enter the bank name." };
  }
  if (!accountName || accountName.length > 100) return { error: "Please enter the account name." };

  const digits = method === "gcash" ? /^\d{10,13}$/ : /^\d{6,30}$/;
  if (!digits.test(accountNumber)) {
    return {
      error: method === "gcash" ? "Please enter a valid GCash mobile number." : "Please enter a valid account number.",
    };
  }

  return { method, bankName: method === "bank" ? bankName : "", accountName, accountNumber };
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

      const count = await pool.query("SELECT count(*)::int AS n FROM user_payment_methods WHERE user_id = $1", [userId]);
      if (count.rows[0].n >= MAX_METHODS) {
        return res.status(400).json({ message: `You can save up to ${MAX_METHODS} payment methods. Delete one first.` });
      }

      const created = await pool.query(
        `INSERT INTO user_payment_methods (user_id, method, bank_name, account_name, account_number, is_default)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [userId, input.method, input.bankName || null, input.accountName || null, input.accountNumber || null, count.rows[0].n === 0]
      );

      return res.status(201).json({ id: created.rows[0].id });
    }

    if (req.method === "PUT") {
      const id = Number(req.body?.id);
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: "Payment method id is required." });

      const owned = await pool.query("SELECT id FROM user_payment_methods WHERE id = $1 AND user_id = $2", [id, userId]);
      if (!owned.rows[0]) return res.status(404).json({ message: "Payment method not found." });

      await pool.query("UPDATE user_payment_methods SET is_default = (id = $2) WHERE user_id = $1", [userId, id]);
      return res.status(200).json({ ok: true });
    }

    if (req.method === "DELETE") {
      const id = Number(req.query.id);
      if (!Number.isInteger(id) || id < 1) return res.status(400).json({ message: "Payment method id is required." });

      const deleted = await pool.query(
        "DELETE FROM user_payment_methods WHERE id = $1 AND user_id = $2 RETURNING is_default",
        [id, userId]
      );
      if (deleted.rowCount === 0) return res.status(404).json({ message: "Payment method not found." });

      if (deleted.rows[0].is_default) {
        await pool.query(
          `UPDATE user_payment_methods SET is_default = true
            WHERE id = (SELECT id FROM user_payment_methods WHERE user_id = $1 ORDER BY id LIMIT 1)`,
          [userId]
        );
      }

      return res.status(200).json({ ok: true });
    }

    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).json({ message: "Method not allowed." });
  } catch (err) {
    console.error("payment methods API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}
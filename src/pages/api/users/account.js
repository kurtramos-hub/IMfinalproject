import { pool } from "../../../lib/bookingsDb";
import { getCustomerUser } from "../../../lib/customerAuth";
import { isValidPhone } from "../../../lib/bookingRules";

// Changes the name and phone number of the logged-in account.
// (Email and password need the login code, so they are not handled here.)
export default async function handler(req, res) {
  if (req.method !== "PUT") {
    res.setHeader("Allow", "PUT");
    return res.status(405).json({ message: "Method not allowed." });
  }

  const user = await getCustomerUser(req);
  if (!user) return res.status(401).json({ message: "Please log in first." });

  const name = String(req.body?.name || "").trim();
  const phone = String(req.body?.phone || "").trim();

  if (name.length < 2 || name.length > 100) {
    return res.status(400).json({ message: "Please enter your full name." });
  }
  if (phone && !isValidPhone(phone)) {
    return res.status(400).json({
      message: "Please enter an 11-digit mobile number that starts with 09, like 09171234567.",
    });
  }

  try {
    await pool.query("UPDATE users SET full_name = $1, phone = $2 WHERE id = $3", [
      name,
      phone,
      Number(user.id),
    ]);

    // Keep the staff-side customer record in step, so staff see the new details
    await pool
      .query("UPDATE customers SET name = $1, phone = $2 WHERE lower(email) = lower($3)", [
        name,
        phone || null,
        String(user.email || ""),
      ])
      .catch((err) => console.error("customer sync failed:", err.message));

    res.setHeader("Cache-Control", "private, no-store");
    return res.status(200).json({ name, phone });
  } catch (err) {
    console.error("account API error:", err);
    return res.status(500).json({ message: "Server error. Please try again." });
  }
}
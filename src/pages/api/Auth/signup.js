
import bcrypt from "bcryptjs";
import { sql } from "../../../lib/db";

export default async function handler(req, res) {
  // Only allow POST requests
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  const { fullName, email, phone, password } = req.body;

  // Validate required fields
  if (!fullName || !email || !phone || !password) {
    return res.status(400).json({
      error: "Name, email, phone and password are required"
    });
  }

  // Validate phone number (exactly 11 digits)
  const cleanPhone = String(phone).replace(/\D/g, "");

  if (cleanPhone.length !== 11) {
    return res.status(400).json({
      error: "Phone number must be exactly 11 digits"
    });
  }

  // Validate password length
  if (typeof password !== "string" || password.length < 8) {
    return res.status(400).json({
      error: "Password must be at least 8 characters"
    });
  }

  try {
    // Clean and normalize email
    const cleanEmail = email.trim().toLowerCase();

    // Check if email already exists
    const existing = await sql`
      SELECT id
      FROM users
      WHERE email = ${cleanEmail}
    `;

    if (existing.length > 0) {
      return res.status(409).json({
        error: "Email already registered"
      });
    }

    // Hash password
    const passwordHash = await bcrypt.hash(password, 10);

    // Insert new user
    const rows = await sql`
      INSERT INTO users (
        full_name,
        email,
        phone,
        password_hash
      )
      VALUES (
        ${fullName.trim()},
        ${cleanEmail},
        ${cleanPhone},
        ${passwordHash}
      )
      RETURNING
        id,
        full_name AS name,
        email,
        phone
    `;

    return res.status(201).json({
      user: rows[0]
    });

  } catch (err) {
    console.error("Registration error:", err);

    return res.status(500).json({
      error: "Something went wrong"
    });
  }
}

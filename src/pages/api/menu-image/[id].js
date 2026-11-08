import pool from "../../../lib/staffDb";

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.setHeader("Allow", "GET, HEAD");
    return res.status(405).end();
  }

  const id = Number(req.query.id);
  if (!Number.isInteger(id) || id < 1) return res.status(404).end();

  try {
    const { rows } = await pool.query(
      "SELECT mime_type, data FROM menu_item_images WHERE item_id = $1",
      [id]
    );
    const image = rows[0];
    if (!image) return res.status(404).end();

    res.setHeader("Content-Type", image.mime_type);
    res.setHeader("Content-Length", image.data.length);
    res.setHeader("X-Content-Type-Options", "nosniff");
    // The pages add ?v=<version> to the address, so a changed photo gets a new address
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");

    return res.status(200).send(image.data);
  } catch (err) {
    console.error("menu image error:", err);
    return res.status(500).end();
  }
}
import pool from "../../../lib/staffDb";
import { requireStaff } from "../../../lib/auth";

// Photos arrive as small data URLs (the staff page shrinks them first)
export const config = { api: { bodyParser: { sizeLimit: "2mb" } } };

const MAX_IMAGE_BYTES = 1500000;

// Set to true to refuse a NEW menu item that has no photo
// (also set PHOTO_REQUIRED to true at the top of the staff Menu page)
const REQUIRE_IMAGE_ON_CREATE = false;

const ORDER = "ORDER BY mc.name ASC NULLS LAST, mi.name ASC";

const ITEM_COLUMNS = `
  mi.id, mi.name, mi.category_id, mi.created_at, mi.updated_at,
  mc.name AS category_name
`;

const SELECT_WITH_PHOTOS = `
  SELECT ${ITEM_COLUMNS},
         (img.item_id IS NOT NULL) AS has_image,
         COALESCE(EXTRACT(EPOCH FROM img.updated_at)::bigint, 0) AS image_version
    FROM menu_items mi
    LEFT JOIN menu_categories mc ON mc.id = mi.category_id
    LEFT JOIN menu_item_images img ON img.item_id = mi.id
`;

const SELECT_WITHOUT_PHOTOS = `
  SELECT ${ITEM_COLUMNS}, FALSE AS has_image, 0 AS image_version
    FROM menu_items mi
    LEFT JOIN menu_categories mc ON mc.id = mi.category_id
`;

const shape = (row) => ({
  ...row,
  has_image: Boolean(row.has_image),
  image_version: Number(row.image_version || 0),
});

async function selectItems(where = "", params = []) {
  try {
    const { rows } = await pool.query(`${SELECT_WITH_PHOTOS} ${where} ${ORDER}`, params);
    return rows.map(shape);
  } catch (err) {
    if (err.code !== "42P01") throw err;

    // The photo table has not been created yet: still list the items, without photos
    console.warn("menu_item_images table is missing. Run its SQL in Neon to enable photos.");
    const { rows } = await pool.query(`${SELECT_WITHOUT_PHOTOS} ${where} ${ORDER}`, params);
    return rows.map(shape);
  }
}

// Checks a data URL like "data:image/jpeg;base64,...." and returns the real image bytes
function parseImage(raw) {
  if (raw === undefined || raw === null || raw === "") return { value: null };
  if (typeof raw !== "string") return { error: "That photo can't be used." };

  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) return { error: "Please use a JPG, PNG or WebP photo." };

  const mime = match[1];
  const buffer = Buffer.from(match[2], "base64");

  if (buffer.length === 0 || buffer.length > MAX_IMAGE_BYTES) {
    return { error: "That photo is too large. Please choose a smaller one." };
  }

  // The file's own first bytes must agree with the type it claims to be
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer.length > 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp =
    buffer.length > 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP";

  const ok =
    (mime === "image/jpeg" && isJpeg) ||
    (mime === "image/png" && isPng) ||
    (mime === "image/webp" && isWebp);

  if (!ok) return { error: "That file isn't a valid photo." };

  return { value: { mime, buffer } };
}

async function saveImage(client, itemId, image) {
  await client.query(
    `INSERT INTO menu_item_images (item_id, mime_type, data, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (item_id)
     DO UPDATE SET mime_type = EXCLUDED.mime_type,
                   data = EXCLUDED.data,
                   updated_at = NOW()`,
    [itemId, image.mime, image.buffer]
  );
}

async function inTransaction(work) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export default async function handler(req, res) {
  if (!requireStaff(req, res)) return;

  try {
    if (req.method === "GET") {
      return res.status(200).json(await selectItems());
    }

    if (req.method === "POST") {
      const { name, category_id } = req.body || {};
      const categoryId = Number(category_id);
      const itemName = typeof name === "string" ? name.trim() : "";

      if (!itemName || !Number.isInteger(categoryId) || categoryId < 1) {
        return res.status(400).json({
          message: "Item name and a valid category are required.",
        });
      }

      const parsed = parseImage(req.body?.image);
      if (parsed.error) return res.status(400).json({ message: parsed.error });

      if (REQUIRE_IMAGE_ON_CREATE && !parsed.value) {
        return res.status(400).json({ message: "Please add a photo of the dish." });
      }

      const newId = await inTransaction(async (client) => {
        const created = await client.query(
          `INSERT INTO menu_items (name, category_id)
           VALUES ($1, $2)
           RETURNING id`,
          [itemName, categoryId]
        );

        if (parsed.value) await saveImage(client, created.rows[0].id, parsed.value);
        return created.rows[0].id;
      });

      const [item] = await selectItems("WHERE mi.id = $1", [newId]);
      return res.status(201).json(item);
    }

    if (req.method === "PUT") {
      const { id, name, category_id } = req.body || {};
      const itemId = Number(id);
      const categoryId = Number(category_id);
      const itemName = typeof name === "string" ? name.trim() : "";

      if (
        !Number.isInteger(itemId) ||
        itemId < 1 ||
        !itemName ||
        !Number.isInteger(categoryId) ||
        categoryId < 1
      ) {
        return res.status(400).json({
          message: "Valid item ID, item name, and category are required.",
        });
      }

      const parsed = parseImage(req.body?.image);
      if (parsed.error) return res.status(400).json({ message: parsed.error });
      const removeImage = req.body?.remove_image === true;

      const found = await inTransaction(async (client) => {
        const updated = await client.query(
          `UPDATE menu_items
              SET name = $1,
                  category_id = $2,
                  updated_at = NOW()
            WHERE id = $3
            RETURNING id`,
          [itemName, categoryId, itemId]
        );
        if (updated.rowCount === 0) return false;

        if (parsed.value) {
          await saveImage(client, itemId, parsed.value);
        } else if (removeImage) {
          await client.query("DELETE FROM menu_item_images WHERE item_id = $1", [itemId]);
        }
        return true;
      });

      if (!found) {
        return res.status(404).json({ message: "Menu item not found." });
      }

      const [item] = await selectItems("WHERE mi.id = $1", [itemId]);
      return res.status(200).json(item);
    }

    if (req.method === "DELETE") {
      const itemId = Number(req.query.id);

      if (!Number.isInteger(itemId) || itemId < 1) {
        return res.status(400).json({
          message: "A valid menu item ID is required.",
        });
      }

      // The photo is removed automatically with the item (ON DELETE CASCADE)
      const result = await pool.query(
        "DELETE FROM menu_items WHERE id = $1 RETURNING id",
        [itemId]
      );

      if (result.rowCount === 0) {
        return res.status(404).json({ message: "Menu item not found." });
      }

      return res.status(200).json({
        message: "Menu item deleted successfully.",
      });
    }

    res.setHeader("Allow", ["GET", "POST", "PUT", "DELETE"]);
    return res.status(405).json({ message: "Method not allowed." });
  } catch (error) {
    console.error("Menu API error:", error);

    if (error.code === "42P01") {
      return res.status(500).json({
        message: "Photo storage isn't set up yet. Run the menu_item_images SQL in Neon.",
      });
    }

    if (error.code === "23503") {
      return res.status(400).json({
        message: "That category does not exist or is still being used.",
      });
    }

    return res.status(500).json({
      message: "Something went wrong while processing menu items.",
    });
  }
}
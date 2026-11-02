import { pool } from "./bookingsDb";

// Read-only data for the public landing page (no staff login needed to view a menu).
//
// Each part is loaded on its own, so if one query fails the landing page falls back to
// its built-in text for that part only, and the real error is printed in the terminal.
const TABLES = {
  categories: "menu_categories", // columns: id, name
  items: "menu_items", //           columns: id, name, category_id
  packages: "catering_packages", // columns: id, name, price, items (text[]), created_at
};

// Same order as the Staff Menu page / printed menu
const MENU_ORDER = [
  "appetizer",
  "soup",
  "vegetable/noodles",
  "beef",
  "pork",
  "chicken",
  "seafood",
  "dessert",
  "drinks",
];

const rank = (name) => {
  const i = MENU_ORDER.indexOf(String(name).trim().toLowerCase());
  return i === -1 ? MENU_ORDER.length : i;
};

async function safe(label, run) {
  try {
    return await run();
  } catch (err) {
    console.error(`[publicMenu] ${label} failed:`, err.message);
    return null;
  }
}

// "items" may be an array, a JSON array, or text with one item per line
function toList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);

  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return toList(parsed);
    } catch {
      // not JSON, treat it as plain text
    }
    return value.split("\n").map((v) => v.trim()).filter(Boolean);
  }

  return [];
}

// The Staff page writes it as an included item, for example "2 Main Dish"
export function mainDishCountOf(items) {
  for (const item of items) {
    const match = String(item).trim().match(/^(\d+)\s+main\s+dish/i);
    if (match) return Number(match[1]);
  }
  return null;
}

export async function getPublicMenu() {
  const categories = await safe("categories + items", async () => {
    const [cats, items] = await Promise.all([
      pool.query(`SELECT id, name FROM ${TABLES.categories}`),
      pool.query(`SELECT id, name, category_id FROM ${TABLES.items} ORDER BY id`),
    ]);

    return cats.rows
      .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name))
      .map((c) => ({
        id: Number(c.id),
        title: c.name,
        items: items.rows
          .filter((i) => Number(i.category_id) === Number(c.id))
          .map((i) => i.name),
      }))
      .filter((c) => c.items.length > 0);
  });

  const packages = await safe("packages", async () => {
    const { rows } = await pool.query(
      `SELECT id, name, price, items FROM ${TABLES.packages} ORDER BY price ASC, id ASC`
    );

    return rows.map((p) => {
      const items = toList(p.items);

      return {
        id: Number(p.id),
        name: p.name,
        price: Number(p.price),
        items,
        mainDishCount: mainDishCountOf(items),
      };
    });
  });

  return { categories, packages };
}

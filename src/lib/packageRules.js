// Shared by the food selection page, the booking page and the booking API,
// so they all agree on what a package allows.
//
// A package line written on the Staff Menu page, such as "2 Main Dish" or
// "1 Appetizer", turns the matching section on, and the number in front of it
// is how many dishes the customer can choose.

export const SECTION_DEFS = [
  { key: "appetizer", title: "APPETIZER", label: "appetizer", plural: "appetizers", match: /appetizer/i },
  { key: "main", title: "MAIN DISH", label: "main dish", plural: "main dishes", match: /main\s*dish/i },
  { key: "soup", title: "SOUP", label: "soup", plural: "soups", match: /soup/i },
  { key: "vegetable", title: "VEGETABLE/NOODLES", label: "vegetable or noodles", plural: "vegetables or noodles", match: /vegetable|noodles/i },
  { key: "dessert", title: "DESSERT", label: "dessert", plural: "desserts", match: /dessert/i },
  { key: "beverage", title: "BEVERAGE", label: "beverage", plural: "beverages", match: /softdrink|juice|drink|beverage/i },
];

// Used only if the package details do not mention any of the sections above
const DEFAULT_SECTIONS = [
  { key: "appetizer", limit: 1 },
  { key: "main", limit: 1 },
  { key: "dessert", limit: 1 },
  { key: "beverage", limit: 1 },
];

// The Main Dish tabs, always shown in this order
export const MAIN_TABS = ["Beef", "Pork", "Chicken", "Seafood"];

// Decides which section a menu category belongs to, from its name
export function classify(categoryName) {
  const n = String(categoryName || "").toLowerCase();

  if (n.includes("beef")) return { group: "main", tab: "Beef" };
  if (n.includes("pork")) return { group: "main", tab: "Pork" };
  if (n.includes("chicken")) return { group: "main", tab: "Chicken" };
  if (n.includes("seafood") || n.includes("fish")) return { group: "main", tab: "Seafood" };
  if (n.includes("appetizer")) return { group: "appetizer", tab: "" };
  if (n.includes("soup")) return { group: "soup", tab: "" };
  if (n.includes("vegetable") || n.includes("noodle")) return { group: "vegetable", tab: "" };
  if (n.includes("dessert")) return { group: "dessert", tab: "" };
  if (n.includes("drink") || n.includes("beverage")) return { group: "beverage", tab: "" };

  return null;
}

export function toList(value) {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === "string") return value.split("\n").map((v) => v.trim()).filter(Boolean);
  return [];
}

// Which sections to show, how many to pick, and what is simply "also included"
// (for example "Fruits").
export function readPackageItems(items) {
  const sections = [];
  const extras = [];

  for (const text of items) {
    const def = SECTION_DEFS.find((d) => d.match.test(text));

    if (!def) {
      extras.push(text);
      continue;
    }
    if (sections.some((s) => s.key === def.key)) continue;

    const number = text.match(/^(\d+)\b/);
    sections.push({ key: def.key, limit: number ? Math.max(1, Number(number[1])) : 1 });
  }

  return { sections: sections.length > 0 ? sections : DEFAULT_SECTIONS, extras };
}

// rows: [{ id, name, category_name }] from menu_items joined with menu_categories
export function groupMenuRows(rows) {
  const grouped = {};

  for (const row of rows) {
    const place = classify(row.category_name);
    if (!place) continue;

    grouped[place.group] = grouped[place.group] || {};
    grouped[place.group][place.tab] = grouped[place.group][place.tab] || [];
    grouped[place.group][place.tab].push({
      id: Number(row.id),
      name: String(row.name),
      // version of the dish photo, null when the dish has no photo
      photo: row.photo_v ? Number(row.photo_v) : null,
    });
  }

  return grouped;
}

// Only sections the package includes, and that have dishes, are kept
export function buildSections(wanted, grouped) {
  return wanted
    .map((spec) => {
      const def = SECTION_DEFS.find((d) => d.key === spec.key);
      const byTab = grouped[spec.key] || {};
      const tabNames = spec.key === "main" ? MAIN_TABS : [""];
      const tabs = tabNames.map((name) => ({ name, items: byTab[name] || [] }));
      const total = tabs.reduce((n, t) => n + t.items.length, 0);

      return {
        key: def.key,
        title: def.title,
        label: def.label,
        plural: def.plural,
        // can't ask for more dishes than the menu has
        limit: Math.min(spec.limit, total),
        tabs,
        total,
      };
    })
    .filter((s) => s.total > 0);
}

// Checks that the chosen dish ids are exactly what the package allows.
// Returns { ok: true, chosen: [{ id, name, section }] } or { ok: false, error }.
export function validateSelection(packageItems, menuRows, ids) {
  const { sections: wanted } = readPackageItems(toList(packageItems));
  const sections = buildSections(wanted, groupMenuRows(menuRows));

  if (sections.length === 0) {
    return { ok: false, error: "The menu is not available right now." };
  }

  const owner = new Map(); // dish id -> section
  const names = new Map(); // dish id -> name

  sections.forEach((s) =>
    s.tabs.forEach((t) =>
      t.items.forEach((i) => {
        owner.set(i.id, s);
        names.set(i.id, i.name);
      })
    )
  );

  const unique = [...new Set(ids.map(Number))];

  if (unique.some((id) => !owner.has(id))) {
    return { ok: false, error: "Some dishes are not available anymore. Please choose again." };
  }

  const counts = {};
  unique.forEach((id) => {
    const key = owner.get(id).key;
    counts[key] = (counts[key] || 0) + 1;
  });

  for (const s of sections) {
    const count = counts[s.key] || 0;

    if (count !== s.limit) {
      return {
        ok: false,
        error: `Please choose ${s.limit} ${s.limit === 1 ? s.label : s.plural}.`,
      };
    }
  }

  return {
    ok: true,
    chosen: unique.map((id) => ({ id, name: names.get(id), section: owner.get(id).title })),
  };
}
import { useState } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { sql } from "../../lib/db";
import { getCustomerUser } from "../../lib/customerAuth";
import { toList, readPackageItems, groupMenuRows, buildSections } from "../../lib/packageRules";

const peso = (n) => `₱${Number(n || 0).toLocaleString("en-PH")}`;

// The photo the staff uploaded on the Menu page. The version in the address makes
// the browser load the new picture right away when staff change it.
const photoUrl = (id, version) => `/api/menu-image/${id}?v=${version}`;

export async function getServerSideProps({ req, res, query }) {
  res.setHeader("Cache-Control", "private, no-store");

  // Only logged-in customers can see this page
  const user = await getCustomerUser(req);
  if (!user) {
    return { redirect: { destination: "/Authentication/login", permanent: false } };
  }

  // The package chosen on the previous page must exist
  const packageId = Number(query.package);
  const toPackages = { redirect: { destination: "/users/package", permanent: false } };
  if (!Number.isInteger(packageId) || packageId < 1) return toPackages;

  let pkg;

  try {
    const found = await sql`
      SELECT id, name, price, items FROM catering_packages WHERE id = ${packageId}
    `;
    if (found.length === 0) return toPackages;
    pkg = found[0];
  } catch (err) {
    console.error("menu page package error:", err);
    return toPackages;
  }

  const { sections: wanted, extras } = readPackageItems(toList(pkg.items));

  let loadError = false;
  let sections = [];

  try {
    // mi.id keeps the order in which staff added the dishes
    let rows;

    try {
      rows = await sql`
        SELECT mi.id, mi.name, mc.name AS category_name,
               (extract(epoch from p.updated_at))::bigint AS photo_v
          FROM menu_items mi
          JOIN menu_categories mc ON mc.id = mi.category_id
          LEFT JOIN menu_item_images p ON p.item_id = mi.id
         ORDER BY mc.name ASC, mi.id ASC
      `;
    } catch (photoErr) {
      // the menu_item_images table is missing: show the menu without pictures
      console.error("menu photos unavailable:", photoErr.message);
      rows = await sql`
        SELECT mi.id, mi.name, mc.name AS category_name
          FROM menu_items mi
          JOIN menu_categories mc ON mc.id = mi.category_id
         ORDER BY mc.name ASC, mi.id ASC
      `;
    }

    // Only sections the package includes, and that have dishes, are shown
    sections = buildSections(wanted, groupMenuRows(rows));
  } catch (err) {
    console.error("customer menu error:", err);
    loadError = true;
  }

  return {
    props: {
      pkg: { id: Number(pkg.id), name: String(pkg.name), price: Number(pkg.price) },
      sections,
      extras,
      loadError,
    },
  };
}

export default function ChooseMenu({ pkg, sections, extras, loadError }) {
  const router = useRouter();
  const [picked, setPicked] = useState({}); // { main: [12, 15], dessert: [40] }
  const [activeTab, setActiveTab] = useState({}); // { main: 1 }
  const [limitHit, setLimitHit] = useState(""); // section key that is full
  const [error, setError] = useState("");

  const nameOf = {};
  sections.forEach((s) =>
    s.tabs.forEach((t) => t.items.forEach((i) => (nameOf[i.id] = i.name)))
  );

  const required = sections.reduce((n, s) => n + s.limit, 0);
  const chosenCount = sections.reduce(
    (n, s) => n + Math.min((picked[s.key] || []).length, s.limit),
    0
  );

  function toggle(section, id) {
    setError("");
    setLimitHit("");

    const current = picked[section.key] || [];

    if (current.includes(id)) {
      setPicked({ ...picked, [section.key]: current.filter((x) => x !== id) });
      return;
    }

    // One dish: tapping another one swaps it
    if (section.limit === 1) {
      setPicked({ ...picked, [section.key]: [id] });
      return;
    }

    if (current.length >= section.limit) {
      setLimitHit(section.key);
      return;
    }

    setPicked({ ...picked, [section.key]: [...current, id] });
  }

  function next() {
    const missing = sections.filter((s) => (picked[s.key] || []).length < s.limit);

    if (missing.length > 0) {
      setError(
        `Please choose your ${missing
          .map((s) => {
            const left = s.limit - (picked[s.key] || []).length;
            return `${left} more ${left === 1 ? s.label : s.plural}`;
          })
          .join(", ")}.`
      );

      document
        .getElementById(`mn-${missing[0].key}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const ids = sections.flatMap((s) => picked[s.key]);
    router.push(`/users/booking?package=${pkg.id}&items=${ids.join(",")}`);
  }

  return (
    <main className="mn-page">
      <Head>
        <title>{`Choose your menu | Dorothy's Kitchen`}</title>
      </Head>

      <div className="mn-wrap">
        <Link href="/users/package" className="mn-back" aria-label="Back to packages">
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="19" x2="5" y1="12" y2="12" />
            <polyline points="12 19 5 12 12 5" />
          </svg>
        </Link>

        <header className="mn-package">
          <p className="mn-package-label">YOUR PACKAGE</p>
          <h1>{pkg.name}</h1>
          <p className="mn-package-price">
            {peso(pkg.price)} <span>per head</span>
          </p>

          {sections.length > 0 && (
            <p className="mn-package-rule">
              Choose{" "}
              {sections
                .map((s) => `${s.limit} ${s.limit === 1 ? s.label : s.plural}`)
                .join(" · ")}
            </p>
          )}

          {extras.length > 0 && (
            <p className="mn-package-extra">Also included: {extras.join(" · ")}</p>
          )}
        </header>

        {loadError && (
          <p className="mn-msg" role="alert">
            The menu can&apos;t be loaded right now. Please try again in a moment.
          </p>
        )}

        {!loadError && sections.length === 0 && (
          <p className="mn-msg">The menu is empty for now. Please check back soon.</p>
        )}

        {sections.map((section) => {
          const chosen = picked[section.key] || [];

          // Open on the first tab that has dishes, unless the customer picked another
          const firstFilled = Math.max(
            0,
            section.tabs.findIndex((t) => t.items.length > 0)
          );
          const tabIndex = Math.min(
            activeTab[section.key] ?? firstFilled,
            section.tabs.length - 1
          );
          const tab = section.tabs[tabIndex];
          const done = chosen.length >= section.limit;

          return (
            <section className="mn-section" key={section.key} id={`mn-${section.key}`}>
              <h2 className="mn-title">{section.title}</h2>

              <span className={`mn-count${done ? " done" : ""}`}>
                {chosen.length}/{section.limit} Selected
              </span>

              {limitHit === section.key && (
                <p className="mn-limit" role="status">
                  You can only choose {section.limit} {section.plural}. Tap a selected dish to
                  remove it first.
                </p>
              )}

              {section.tabs.length > 1 && (
                <div className="mn-tabs" role="tablist">
                  {section.tabs.map((t, i) => (
                    <button
                      key={t.name}
                      type="button"
                      role="tab"
                      aria-selected={i === tabIndex}
                      className={`mn-tab${i === tabIndex ? " on" : ""}`}
                      onClick={() => setActiveTab((prev) => ({ ...prev, [section.key]: i }))}
                    >
                      {t.name}
                    </button>
                  ))}
                </div>
              )}

              {tab.items.length === 0 ? (
                <p className="mn-empty">No items in this tab yet.</p>
              ) : (
                <div className="mn-items">
                  {tab.items.map((item) => {
                    const on = chosen.includes(item.id);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        className={`mn-item${on ? " on" : ""}`}
                        aria-pressed={on}
                        onClick={() => toggle(section, item.id)}
                      >
                        <span className="mn-photo">
                          {item.photo && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={photoUrl(item.id, item.photo)}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = "none";
                              }}
                            />
                          )}
                        </span>
                        <span className="mn-name">{item.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}

        {chosenCount > 0 && (
          <section className="mn-recap" aria-label="Your selection">
            <h2>Your selection</h2>

            <ul>
              {sections
                .filter((s) => (picked[s.key] || []).length > 0)
                .map((s) => (
                  <li key={s.key}>
                    <span>{s.title}</span>
                    <b>{picked[s.key].map((id) => nameOf[id]).join(", ")}</b>
                  </li>
                ))}
            </ul>
          </section>
        )}

        {error && (
          <p className="mn-error" role="alert">
            {error}
          </p>
        )}

        <div className="mn-bar">
          <p>
            <b>
              {chosenCount} of {required}
            </b>{" "}
            dishes chosen
          </p>

          <button
            type="button"
            className="mn-continue"
            onClick={next}
            disabled={sections.length === 0}
          >
            Continue
          </button>
        </div>
      </div>

      <style jsx global>{`
        .mn-page {
          min-height: 100vh;
          padding: 36px 20px 40px;
          background: #000;
          color: #ececec;
          font: 14px/1.4 "Segoe UI", system-ui, -apple-system, Roboto, Arial, sans-serif;
        }
        .mn-wrap {
          max-width: 760px;
          margin: 0 auto;
        }
        .mn-back {
          display: inline-grid;
          place-items: center;
          width: 40px;
          height: 40px;
          border-radius: 10px;
          color: #fff;
          transition: background-color 0.2s;
        }
        .mn-back:hover {
          background: #1f1f1f;
        }

        /* Package summary */
        .mn-package {
          margin: 12px auto 0;
          padding: 22px 20px;
          max-width: 520px;
          border: 1px solid #66551e;
          border-radius: 14px;
          background: #121212;
          text-align: center;
        }
        .mn-package-label {
          margin: 0;
          font-size: 10px;
          letter-spacing: 0.14em;
          color: #9a9a9a;
        }
        .mn-package h1 {
          margin: 6px 0 2px;
          font-size: 24px;
          font-weight: 600;
          color: #d6b335;
        }
        .mn-package-price {
          margin: 0;
          font-size: 18px;
          font-weight: 600;
        }
        .mn-package-price span {
          font-size: 11px;
          font-weight: 400;
          color: #9a9a9a;
        }
        .mn-package-rule {
          margin: 14px 0 0;
          padding-top: 14px;
          border-top: 1px solid #2d2d2d;
          font-size: 12px;
          line-height: 1.6;
          color: #ececec;
        }
        .mn-package-extra {
          margin: 6px 0 0;
          font-size: 11px;
          color: #9a9a9a;
        }

        .mn-msg {
          margin: 40px 0;
          text-align: center;
          color: #9a9a9a;
        }
        .mn-section {
          display: flex;
          flex-direction: column;
          align-items: center;
          margin-top: 56px;
          scroll-margin-top: 24px;
        }
        .mn-title {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 28px;
          margin: 0 0 14px;
          font-size: 22px;
          font-weight: 500;
          letter-spacing: 0.02em;
          color: #d6b335;
        }
        .mn-title::before,
        .mn-title::after {
          content: "";
          width: 56px;
          height: 1px;
          background: #666;
        }
        .mn-count {
          padding: 3px 12px;
          border-radius: 999px;
          background: #1c1c1c;
          font-size: 10px;
          color: #bdbdbd;
          transition: background-color 0.2s, color 0.2s;
        }
        .mn-count.done {
          background: #3b3410;
          color: #d6b335;
        }
        .mn-limit {
          margin: 10px 0 0;
          max-width: 360px;
          font-size: 11px;
          text-align: center;
          color: #e6c84a;
        }
        .mn-tabs {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 10px;
          margin-top: 22px;
        }
        .mn-tab {
          min-width: 84px;
          padding: 7px 16px;
          border: 1px solid #2d2d2d;
          border-radius: 6px;
          background: #121212;
          color: #ececec;
          font: inherit;
          font-size: 11px;
          cursor: pointer;
          transition: background-color 0.2s, color 0.2s, border-color 0.2s;
        }
        .mn-tab:hover {
          border-color: #d6b335;
        }
        .mn-tab.on {
          border-color: #d6b335;
          background: #d6b335;
          color: #111;
          font-weight: 600;
        }
        .mn-empty {
          margin: 28px 0 0;
          font-size: 12px;
          color: #9a9a9a;
        }

        /* Dishes */
        .mn-items {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(118px, 1fr));
          gap: 12px;
          width: 100%;
          max-width: 620px;
          margin: 24px auto 0;
        }
        .mn-item {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 8px 8px 12px;
          border: 1px solid #2d2d2d;
          border-radius: 10px;
          background: #121212;
          color: #fff;
          font: inherit;
          cursor: pointer;
          transition: border-color 0.2s, transform 0.2s, background-color 0.2s;
        }
        .mn-item:hover {
          border-color: #66551e;
          transform: translateY(-2px);
        }
        .mn-item.on {
          border-color: #d6b335;
          background: #1a170a;
          color: #d6b335;
        }
        .mn-item.on::after {
          content: "✓";
          position: absolute;
          top: 14px;
          right: 14px;
          display: grid;
          place-items: center;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: #d6b335;
          color: #111;
          font-size: 13px;
          font-weight: 700;
        }
        /* Square photo. Put the food picture at public/images/food.jpg;
           until then the restaurant photo shows instead. */
        .mn-photo {
          position: relative;
          overflow: hidden;
          display: block;
          width: 100%;
          aspect-ratio: 1 / 1;
          border-radius: 6px;
          background:
            url("/images/food.jpg") center / cover no-repeat,
            #1d1c17 url("/images/home.jpg") center / cover no-repeat;
        }
        .mn-photo img {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        .mn-name {
          font-size: 12px;
          line-height: 1.3;
          text-align: center;
        }

        /* Recap */
        .mn-recap {
          margin: 56px auto 0;
          max-width: 520px;
          padding: 18px 20px;
          border: 1px solid #2d2d2d;
          border-radius: 12px;
          background: #101010;
        }
        .mn-recap h2 {
          margin: 0 0 12px;
          font-size: 13px;
          font-weight: 600;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: #d6b335;
        }
        .mn-recap ul {
          display: flex;
          flex-direction: column;
          gap: 10px;
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .mn-recap li {
          display: flex;
          justify-content: space-between;
          gap: 16px;
          font-size: 12px;
        }
        .mn-recap li span {
          flex: none;
          color: #9a9a9a;
        }
        .mn-recap li b {
          font-weight: 500;
          text-align: right;
        }

        .mn-error {
          margin: 28px 0 0;
          text-align: center;
          color: #f08a8a;
        }

        /* Progress + Continue stay visible while scrolling */
        .mn-bar {
          position: sticky;
          bottom: 16px;
          z-index: 5;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          max-width: 520px;
          margin: 40px auto 0;
          padding: 12px 14px 12px 20px;
          border: 1px solid #2d2d2d;
          border-radius: 12px;
          background: rgba(12, 12, 12, 0.94);
          backdrop-filter: blur(6px);
        }
        .mn-bar p {
          margin: 0;
          font-size: 12px;
          color: #bdbdbd;
        }
        .mn-bar b {
          color: #d6b335;
        }
        .mn-continue {
          padding: 12px 28px;
          border: 0;
          border-radius: 8px;
          background: #d6b335;
          color: #111;
          font: inherit;
          font-weight: 600;
          cursor: pointer;
          transition: filter 0.2s, transform 0.15s;
        }
        .mn-continue:hover {
          filter: brightness(1.08);
        }
        .mn-continue:active {
          transform: scale(0.98);
        }
        .mn-continue:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .mn-item:focus-visible,
        .mn-tab:focus-visible,
        .mn-continue:focus-visible,
        .mn-back:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: 2px;
        }

        @media (max-width: 480px) {
          .mn-title {
            gap: 14px;
            font-size: 18px;
          }
          .mn-title::before,
          .mn-title::after {
            width: 28px;
          }
          .mn-items {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .mn-item:hover {
            transform: none;
          }
        }
      `}</style>
    </main>
  );
}
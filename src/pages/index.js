import { useEffect, useState } from "react";
import Link from "next/link";
import { getCustomerUser } from "../lib/customerAuth";
import { getPublicMenu } from "../lib/publicMenu";

const peso = (n) => `₱${Number(n || 0).toLocaleString("en-PH")}`;

// Used only when the database cannot be read, so the page never breaks
const fallbackMenu = [
  { id: "appetizer", title: "APPETIZER", items: ["Caesar Salad", "Chef's Salad", "Mixed Garden Salad"] },
  { id: "soup", title: "SOUP", items: ["Crab and Corn Soup", "Cream of Chicken Soup", "Cream of Asparagus Soup", "Creamy Mushroom Soup"] },
  { id: "veg", title: "VEGETABLE/NOODLES", items: ["Stir Fried Vegetables", "Buttered Vegetables", "Cantonese-Style Noodles", "Stir-fried Noodles"] },
  { id: "beef", title: "BEEF", items: ["Beef Steak", "Beef Broccoli", "Beef Caldereta", "Beef in Oyster Sauce", "Creamy Beef in Mushroom", "Beef Stroganoff"] },
  { id: "pork", title: "PORK", items: ["Braised Pork", "Pork Afritada", "Spicy Pork Spareribs", "Sweet & Sour Pork", "Pork in Shrimp Paste", "Baby Back Ribs"] },
  { id: "chicken", title: "CHICKEN", items: ["Garlic Chicken", "Battered Chicken", "Chicken Cordon Bleu", "Teriyaki Chicken", "Spicy Chicken"] },
  { id: "seafood", title: "SEAFOOD", items: ["Filet-o-Fish Sweet & Sour", "Filet-o-Fish with Tartar Dip", "Garlic Shrimp", "Cajun Seafood Boil", "Fish-o-Fish", "w/Mango Pomelo Salad"] },
  { id: "dessert", title: "DESSERT", items: ["Mango Tapioca", "Fruit Salad", "Buko Pandan", "Creamy Cheese", "Macaroon", "Fruit Platter"] },
  { id: "drinks", title: "DRINKS", items: ["Softdrinks of Choice", "Red Iced Tea", "Four Seasons Juice", "Cucumber Lemonade"] },
];

const inclusionsFor = (mainDishes) => [
  "1 Appetizer",
  `${mainDishes} Main Dish`,
  "1 Soup",
  "1 Vegetable/Noodles",
  "1 Dessert",
  "1 round softdrinks or juice with steamed rice",
  "Fruits",
];

const fallbackPackages = [
  { id: "set-a", name: "SET A", price: 380, items: inclusionsFor(2), mainDishCount: 2 },
  { id: "set-b", name: "SET B", price: 420, items: inclusionsFor(3), mainDishCount: 3 },
  { id: "set-c", name: "SET C", price: 460, items: inclusionsFor(4), mainDishCount: 4 },
];

const steps = [
  { title: "Choose a package", text: "Pick the set that fits your event and your budget per head." },
  { title: "Select your dishes", text: "Build your menu from our appetizers, mains, soups, desserts and more." },
  { title: "We confirm your booking", text: "Our team reviews your request and confirms your event date." },
];

// Runs on the server for every visit, so the nav knows who is logged in
// and the menu and packages are always the same as the Staff pages.
export async function getServerSideProps({ req, res }) {
  res.setHeader("Cache-Control", "private, no-store");

  const [user, publicMenu] = await Promise.all([
    getCustomerUser(req),
    getPublicMenu(),
  ]);

  return {
    props: {
      customer: user
        ? { id: Number(user.id), name: user.name || "", email: user.email || "" }
        : null,
      // null means the database could not be read: the page uses its built-in text
      menuCategories: publicMenu.categories ?? null,
      packages: publicMenu.packages ?? null,
    },
  };
}

// Profile icon: opens the profile page when a customer is logged in
function ProfileMenu({ customer }) {
  return (
    <Link
      href="/users/profile"
      className="pm-btn"
      aria-label="My profile"
      title={customer.name}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <circle cx="12" cy="10" r="3" />
        <path d="M6.2 18.5c1.2-2.2 3.4-3.5 5.8-3.5s4.6 1.3 5.8 3.5" />
      </svg>
    </Link>
  );
}

export default function Home({ customer, menuCategories, packages }) {
  const menu = menuCategories ?? fallbackMenu;
  const packageList = packages ?? fallbackPackages;

  const [activeCategory, setActiveCategory] = useState("all");
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  // The navbar stays on screen while scrolling and gets slimmer after the top
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);

    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const closeMenu = () => setMenuOpen(false);

  const shownCategories =
    activeCategory === "all"
      ? menu
      : menu.filter((c) => String(c.id) === activeCategory);

  const fromPrice = packageList.length
    ? Math.min(...packageList.map((p) => p.price))
    : null;

  const bookHref = customer ? "/users/package" : "/Authentication/login";

  return (
    <main className="landing-page">
      <nav className={`navbar${scrolled ? " scrolled" : ""}`} aria-label="Main">
        <div className="nav-left">
          <a href="#home">HOME</a>
          <a href="#packages">PACKAGES</a>
        </div>

        <a href="#home" className="brand">
          <span className="brand-icon">♨</span>
          <span className="brand-script">Dorothy&apos;s</span>
          <span className="brand-subtitle">K I T C H E N</span>
        </a>

        <div className="nav-right">
          <a href="#menu">MENU</a>
          <a href="#contact">ABOUT US</a>
        </div>

        <div className="nav-actions">
          {customer ? (
            <ProfileMenu customer={customer} />
          ) : (
            <>
              <Link href="/Authentication/login" className="nav-login">LOG IN</Link>
              <Link href="/Authentication/signup" className="nav-signup">SIGN UP</Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="mobile-menu"
          aria-expanded={menuOpen}
          aria-controls="mobile-links"
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? "✕" : "☰"}
        </button>

        {menuOpen && (
          <div id="mobile-links" className="mobile-links">
            <a href="#home" onClick={closeMenu}>HOME</a>
            <a href="#packages" onClick={closeMenu}>PACKAGES</a>
            <a href="#menu" onClick={closeMenu}>MENU</a>
            <a href="#contact" onClick={closeMenu}>ABOUT US</a>
          </div>
        )}
      </nav>

      <section
        id="home"
        className="hero"
        style={{ backgroundImage: "url('/images/home.jpg')" }}
      >
        <div className="hero-overlay" />
        <div className="hero-content">
          <p className="eyebrow">ELEGANT CATERING FOR EVERY OCCASION</p>
          <h1>Dorothy&apos;s Kitchen</h1>
          <h2>
            Your Event, Perfectly
            <br />
            Catered.
          </h2>
          <p className="hero-description">
            Making your special moments more memorable,
            one delicious dish at a time.
          </p>

          <div className="hero-actions">
            <Link href={bookHref} className="book-button">
              Book Now <span>↗</span>
            </Link>

            <a href="#menu" className="ghost-button">
              View Menu
            </a>
          </div>
        </div>

        <div className="hero-bottom">
          <span>
            {fromPrice ? `PACKAGES FROM ${peso(fromPrice)} / HEAD` : "ELEGANT CATERING"}
          </span>
          <span>FREE TRANSPORT WITHIN 10 KM</span>
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="steps-section" aria-label="How booking works">
        <div className="steps-grid">
          {steps.map((step, index) => (
            <article className="step-card" key={step.title}>
              <span className="step-number">{index + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
            </article>
          ))}
        </div>
      </section>

      {/* MENU SECTION */}
      <section id="menu" className="menu-section">
        <div className="section-heading">
          <span />
          <h2>MENU</h2>
          <span />
        </div>

        {menu.length === 0 ? (
          <p className="empty-note">Our menu is being updated. Please check back soon.</p>
        ) : (
          <>
            <div className="menu-filters" role="group" aria-label="Filter menu by category">
              <button
                type="button"
                className="menu-chip"
                aria-pressed={activeCategory === "all"}
                onClick={() => setActiveCategory("all")}
              >
                All
              </button>

              {menu.map((category) => (
                <button
                  key={category.id}
                  type="button"
                  className="menu-chip"
                  aria-pressed={activeCategory === String(category.id)}
                  onClick={() => setActiveCategory(String(category.id))}
                >
                  {category.title}
                </button>
              ))}
            </div>

            <div className={`menu-grid ${activeCategory === "all" ? "" : "single"}`}>
              {shownCategories.map((category) => (
                <article className="menu-card" key={category.id}>
                  <h3>{category.title}</h3>
                  <div className="gold-diamond">
                    <span />
                  </div>
                  <ul>
                    {category.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
          </>
        )}
      </section>

      {/* PACKAGES SECTION */}
      <section id="packages" className="packages-section">
        <div className="section-heading">
          <span />
          <h2>PACKAGES</h2>
          <span />
        </div>

        {packageList.length === 0 ? (
          <p className="empty-note">Our packages are being updated. Please check back soon.</p>
        ) : (
          <div className="package-list">
            {packageList.map((pkg) => (
              <article className="package-card" key={pkg.id}>
                <div className="package-header">
                  <h3>{pkg.name}</h3>
                  <p>
                    {peso(pkg.price)}
                    <span> per head</span>
                  </p>
                </div>

                <div className="gold-diamond">
                  <span />
                </div>

                {pkg.mainDishCount > 0 && (
                  <p className="package-choice">
                    Choose <b>{pkg.mainDishCount}</b> main dish
                    {pkg.mainDishCount === 1 ? "" : "es"}
                  </p>
                )}

                <p className="package-label">WHAT&apos;S INCLUDED</p>

                {pkg.items.length > 0 ? (
                  <ul className="package-items">
                    {pkg.items.map((item, index) => (
                      <li key={`${pkg.id}-${index}`}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="empty-note small">Package details coming soon.</p>
                )}

              </article>
            ))}
          </div>
        )}

        <div className="catering-notes">
          <p>
            <strong>Outside Catering (Client Venue)</strong>
            <br />
            Inclusions: 4 hours of service, buffet table set-up with warmers,
            lamps, utensils and buffet staff.
          </p>

          <p>
            <strong>Other</strong>
            <br />
            Additional transportation charges will apply and will vary
            depending on the location. Transportation is provided at no cost
            within a 10km radius from our location.
          </p>

          <p>
            <strong>In-house Venue</strong>
            <br />
            Seminar: free flowing coffee.
          </p>
        </div>
      </section>

      {/* CONTACT FOOTER */}
      <footer id="contact" className="footer contact-footer">
        <div>
          <h3>Contact Details</h3>
          <p>
            <a href="tel:09105560400">0910 556 0400</a>
            &nbsp; | &nbsp;
            <a href="tel:09155329298">0915 532 9298</a>
          </p>
        </div>

        <div>
          <h3>Located at</h3>
          <p>No. 28 Bangus St., Brgy. Wilfredo Aquino.</p>
        </div>
      </footer>

      <style jsx global>{`
        .pm-btn {
          display: inline-grid;
          place-items: center;
          width: 42px;
          height: 42px;
          border: 0;
          border-radius: 50%;
          background: transparent;
          color: #d6b335;
          text-decoration: none;
          cursor: pointer;
          transition: background-color 0.2s, transform 0.15s;
        }
        .pm-btn:hover {
          background: rgba(214, 179, 53, 0.15);
        }
        .pm-btn:active {
          transform: scale(0.94);
        }
        .pm-btn:focus-visible {
          outline: 2px solid #d6b335;
          outline-offset: 2px;
        }
      `}</style>
    </main>
  );
}
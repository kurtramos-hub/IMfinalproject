import { useCallback, useEffect, useState } from "react";
import { requestApi } from "../../lib/bookingsClient";
import { CONTACT, FAQ, PRIVACY, TERMS } from "../../lib/siteInfo";
import {
  DOWNPAYMENT_PERCENT,
  PAYMENT_NOTE,
  PHONE_HINT,
  PHONE_LENGTH,
  cleanPhone,
  isValidPhone,
} from "../../lib/bookingRules";

function Messages({ error, notice }) {
  return (
    <>
      {error && (
        <p className="pf-msg error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="pf-msg ok" role="status">
          {notice}
        </p>
      )}
    </>
  );
}

// Loads a list from an API and reloads it after changes
function useApiList(url, fallbackMessage) {
  const [data, setData] = useState(null); // null = still loading
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await requestApi(url);
      const isInbox = url.includes("notifications");
      const looksRight = isInbox ? Array.isArray(result?.items) : Array.isArray(result);

      if (!looksRight) {
        console.error("Unexpected answer from", url, result);
        throw new Error("The server sent back something unexpected. Please refresh the page.");
      }

      setData(result);
      setError("");
    } catch (err) {
      setError(err.message || fallbackMessage);
      setData((prev) => prev ?? (url.includes("notifications") ? { unread: 0, items: [] } : []));
    }
  }, [url, fallbackMessage]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, setError, load };
}

/* ------------------------------------------------------------------ */
/* Account: name and phone                                             */
/* ------------------------------------------------------------------ */

export function EditAccountForm({ profile, onSaved, onCancel }) {
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setError("");

    if (name.trim().length < 2) {
      setError("Please enter your full name.");
      return;
    }

    if (phone && !isValidPhone(phone)) {
      setError("Please enter an 11-digit mobile number that starts with 09.");
      return;
    }

    setSaving(true);

    try {
      const saved = await requestApi("/api/users/account", "PUT", {
        name: name.trim(),
        phone: phone.trim(),
      });
      onSaved(saved);
    } catch (err) {
      setError(err.message || "We couldn't save your changes.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="pf-form" onSubmit={submit} noValidate>
      <Messages error={error} />

      <div className="pf-field">
        <label htmlFor="pf-name">Full name</label>
        <input id="pf-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
      </div>

      <div className="pf-field">
        <label htmlFor="pf-phone">Phone number</label>
        <input
          id="pf-phone"
          type="tel"
          inputMode="numeric"
          placeholder="09171234567"
          value={phone}
          onChange={(e) => setPhone(cleanPhone(e.target.value))}
          maxLength={PHONE_LENGTH}
        />
        <small className="pf-field-hint">{PHONE_HINT}</small>
      </div>

      <div className="pf-actions">
        <button type="button" className="pf-btn ghost" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="pf-btn" disabled={saving}>
          {saving ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* Saved addresses                                                     */
/* ------------------------------------------------------------------ */

const emptyAddress = { label: "", address: "" };

export function AddressesPanel() {
  const { data: items, error, setError, load } = useApiList(
    "/api/users/addresses",
    "We couldn't load your addresses."
  );
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState(null); // null, "new" or an address
  const [form, setForm] = useState(emptyAddress);
  const [saving, setSaving] = useState(false);

  const setField = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  function startAdd() {
    setEditing("new");
    setForm(emptyAddress);
    setError("");
    setNotice("");
  }

  function startEdit(address) {
    setEditing(address);
    setForm({ label: address.label, address: address.address });
    setError("");
    setNotice("");
  }

  async function save(event) {
    event.preventDefault();
    setError("");

    if (!form.label.trim()) {
      setError("Please enter a short name for this address, like Home.");
      return;
    }
    if (form.address.trim().length < 5) {
      setError("Please enter the full address.");
      return;
    }

    setSaving(true);

    try {
      const body = { label: form.label.trim(), address: form.address.trim() };

      if (editing === "new") {
        await requestApi("/api/users/addresses", "POST", body);
        setNotice("Address saved.");
      } else {
        await requestApi("/api/users/addresses", "PUT", { id: editing.id, ...body });
        setNotice("Address updated.");
      }

      setEditing(null);
      await load();
    } catch (err) {
      setError(err.message || "We couldn't save the address.");
    } finally {
      setSaving(false);
    }
  }

  async function makeDefault(address) {
    setError("");
    try {
      await requestApi("/api/users/addresses", "PUT", { id: address.id, is_default: true });
      setNotice(`${address.label} is now your default address.`);
      await load();
    } catch (err) {
      setError(err.message || "We couldn't update your default address.");
    }
  }

  async function remove(address) {
    if (!window.confirm(`Delete "${address.label}"?`)) return;

    setError("");
    try {
      await requestApi(`/api/users/addresses?id=${encodeURIComponent(address.id)}`, "DELETE");
      setNotice("Address deleted.");
      await load();
    } catch (err) {
      setError(err.message || "We couldn't delete the address.");
    }
  }

  return (
    <div className="pf-panel">
      <p className="pf-hint">Save the places you often use, then pick them when you book.</p>
      <Messages error={error} notice={notice} />

      {items === null ? (
        <p className="pf-empty">Loading...</p>
      ) : (
        <>
          {items.length === 0 && editing !== "new" && <p className="pf-empty">No saved addresses yet.</p>}

          <ul className="pf-items">
            {items.map((a) => (
              <li key={a.id} className="pf-item">
                <div className="pf-item-main">
                  <b>
                    {a.label}
                    {a.is_default && <span className="pf-tag">Default</span>}
                  </b>
                  <span>{a.address}</span>
                </div>

                <div className="pf-item-actions">
                  {!a.is_default && (
                    <button type="button" className="pf-link" onClick={() => makeDefault(a)}>
                      Make default
                    </button>
                  )}
                  <button type="button" className="pf-link" onClick={() => startEdit(a)}>
                    Edit
                  </button>
                  <button type="button" className="pf-link danger" onClick={() => remove(a)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {editing ? (
            <form className="pf-form" onSubmit={save} noValidate>
              <div className="pf-field">
                <label htmlFor="pf-addr-label">Name</label>
                <input
                  id="pf-addr-label"
                  placeholder="Home, Office, Venue..."
                  value={form.label}
                  onChange={setField("label")}
                  maxLength={40}
                />
              </div>

              <div className="pf-field">
                <label htmlFor="pf-addr">Address</label>
                <textarea
                  id="pf-addr"
                  rows={3}
                  placeholder="Street, barangay, city"
                  value={form.address}
                  onChange={setField("address")}
                  maxLength={250}
                />
              </div>

              <div className="pf-actions">
                <button type="button" className="pf-btn ghost" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button type="submit" className="pf-btn" disabled={saving}>
                  {saving ? "Saving..." : editing === "new" ? "Save address" : "Save changes"}
                </button>
              </div>
            </form>
          ) : (
            items.length < 10 && (
              <button type="button" className="pf-btn small" onClick={startAdd}>
                + Add address
              </button>
            )
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Payment methods                                                     */
/* ------------------------------------------------------------------ */

const METHOD_NAME = { gcash: "GCash", bank: "Bank transfer", cash: "Cash" };
const emptyPayment = { method: "gcash", bank_name: "", account_name: "", account_number: "" };

export function PaymentPanel() {
  const { data: items, error, setError, load } = useApiList(
    "/api/users/payment-methods",
    "We couldn't load your payment methods."
  );
  const [notice, setNotice] = useState("");
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(emptyPayment);
  const [saving, setSaving] = useState(false);

  const setField = (field) => (e) => setForm((prev) => ({ ...prev, [field]: e.target.value }));

  async function save(event) {
    event.preventDefault();
    setError("");
    setSaving(true);

    try {
      await requestApi("/api/users/payment-methods", "POST", form);
      setNotice("Payment method saved.");
      setAdding(false);
      setForm(emptyPayment);
      await load();
    } catch (err) {
      setError(err.message || "We couldn't save the payment method.");
    } finally {
      setSaving(false);
    }
  }

  async function makeDefault(item) {
    setError("");
    try {
      await requestApi("/api/users/payment-methods", "PUT", { id: item.id });
      setNotice(`${METHOD_NAME[item.method]} is now your default.`);
      await load();
    } catch (err) {
      setError(err.message || "We couldn't update your default.");
    }
  }

  async function remove(item) {
    if (!window.confirm(`Delete this ${METHOD_NAME[item.method]} payment method?`)) return;

    setError("");
    try {
      await requestApi(`/api/users/payment-methods?id=${encodeURIComponent(item.id)}`, "DELETE");
      setNotice("Payment method deleted.");
      await load();
    } catch (err) {
      setError(err.message || "We couldn't delete the payment method.");
    }
  }

  return (
    <div className="pf-panel">
      <div className="pf-callout">
        <b>How to pay your downpayment</b>
        <p>
          We ask for a {DOWNPAYMENT_PERCENT}% downpayment to confirm your booking. {PAYMENT_NOTE}
        </p>
      </div>

      <p className="pf-hint">
        Save how you usually pay so our team can match your payment faster. We never store card
        numbers.
      </p>
      <Messages error={error} notice={notice} />

      {items === null ? (
        <p className="pf-empty">Loading...</p>
      ) : (
        <>
          {items.length === 0 && !adding && <p className="pf-empty">No saved payment methods yet.</p>}

          <ul className="pf-items">
            {items.map((m) => (
              <li key={m.id} className="pf-item">
                <div className="pf-item-main">
                  <b>
                    {METHOD_NAME[m.method]}
                    {m.bank_name ? ` • ${m.bank_name}` : ""}
                    {m.is_default && <span className="pf-tag">Default</span>}
                  </b>
                  <span>
                    {m.method === "cash"
                      ? "Pay in cash to our team"
                      : `${m.account_name} • •••• ${m.last4}`}
                  </span>
                </div>

                <div className="pf-item-actions">
                  {!m.is_default && (
                    <button type="button" className="pf-link" onClick={() => makeDefault(m)}>
                      Make default
                    </button>
                  )}
                  <button type="button" className="pf-link danger" onClick={() => remove(m)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>

          {adding ? (
            <form className="pf-form" onSubmit={save} noValidate>
              <div className="pf-field">
                <label htmlFor="pf-method">Method</label>
                <select id="pf-method" value={form.method} onChange={setField("method")}>
                  <option value="gcash">GCash</option>
                  <option value="bank">Bank transfer</option>
                  <option value="cash">Cash</option>
                </select>
              </div>

              {form.method === "bank" && (
                <div className="pf-field">
                  <label htmlFor="pf-bank">Bank name</label>
                  <input
                    id="pf-bank"
                    placeholder="e.g. BDO"
                    value={form.bank_name}
                    onChange={setField("bank_name")}
                    maxLength={80}
                  />
                </div>
              )}

              {form.method !== "cash" && (
                <>
                  <div className="pf-field">
                    <label htmlFor="pf-acc-name">Account name</label>
                    <input
                      id="pf-acc-name"
                      value={form.account_name}
                      onChange={setField("account_name")}
                      maxLength={100}
                    />
                  </div>

                  <div className="pf-field">
                    <label htmlFor="pf-acc-no">
                      {form.method === "gcash" ? "GCash mobile number" : "Account number"}
                    </label>
                    <input
                      id="pf-acc-no"
                      inputMode="numeric"
                      value={form.account_number}
                      onChange={setField("account_number")}
                      maxLength={30}
                    />
                  </div>
                </>
              )}

              <div className="pf-actions">
                <button type="button" className="pf-btn ghost" onClick={() => setAdding(false)}>
                  Cancel
                </button>
                <button type="submit" className="pf-btn" disabled={saving}>
                  {saving ? "Saving..." : "Save"}
                </button>
              </div>
            </form>
          ) : (
            items.length < 5 && (
              <button
                type="button"
                className="pf-btn small"
                onClick={() => {
                  setAdding(true);
                  setError("");
                  setNotice("");
                }}
              >
                + Add payment method
              </button>
            )
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Notifications                                                       */
/* ------------------------------------------------------------------ */

const when = (iso) =>
  new Date(iso).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });

export function NotificationsPanel({ onUnread }) {
  const { data, error, setError, load } = useApiList(
    "/api/users/notifications",
    "We couldn't load your notifications."
  );

  useEffect(() => {
    if (data) onUnread(data.unread);
  }, [data, onUnread]);

  async function markRead(item) {
    if (item.is_read) return;

    try {
      await requestApi("/api/users/notifications", "PUT", { id: item.id });
      await load();
    } catch (err) {
      setError(err.message || "We couldn't update the notification.");
    }
  }

  async function markAll() {
    try {
      await requestApi("/api/users/notifications", "PUT", { all: true });
      await load();
    } catch (err) {
      setError(err.message || "We couldn't update your notifications.");
    }
  }

  return (
    <div className="pf-panel">
      <Messages error={error} />

      {data === null ? (
        <p className="pf-empty">Loading...</p>
      ) : data.items.length === 0 ? (
        <p className="pf-empty">No notifications yet. Updates about your bookings will show here.</p>
      ) : (
        <>
          {data.unread > 0 && (
            <button type="button" className="pf-link" onClick={markAll}>
              Mark all as read
            </button>
          )}

          <ul className="pf-items">
            {data.items.map((n) => (
              <li key={n.id} className={`pf-item${n.is_read ? "" : " unread"}`}>
                <button type="button" className="pf-note" onClick={() => markRead(n)}>
                  <b>
                    {!n.is_read && <span className="pf-dot" aria-label="Unread" />}
                    {n.title}
                  </b>
                  {n.body && <span>{n.body}</span>}
                  <small>{when(n.created_at)}</small>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Help & Support                                                      */
/* ------------------------------------------------------------------ */

export function HelpPanel() {
  return (
    <div className="pf-panel">
      <div className="pf-callout">
        <b>Need help? Contact us</b>
        <p>
          {CONTACT.phones.map((p, i) => (
            <span key={p.tel}>
              {i > 0 && " | "}
              <a href={`tel:${p.tel}`}>{p.label}</a>
            </span>
          ))}
        </p>
        <p>{CONTACT.address}</p>
      </div>

      <h3 className="pf-sub">Frequently asked questions</h3>
      <div className="pf-faq">
        {FAQ.map((item) => (
          <details key={item.q}>
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Terms & Privacy                                                     */
/* ------------------------------------------------------------------ */

export function LegalPanel() {
  const [tab, setTab] = useState("terms");
  const sections = tab === "terms" ? TERMS : PRIVACY;

  return (
    <div className="pf-panel">
      <div className="pf-tabs" role="tablist">
        {[
          ["terms", "Terms of service"],
          ["privacy", "Privacy"],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            className={`pf-tab${tab === key ? " on" : ""}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="pf-legal">
        {sections.map((section) => (
          <section key={section.title}>
            <h3>{section.title}</h3>
            <p>{section.text}</p>
          </section>
        ))}
      </div>
    </div>
  );
}
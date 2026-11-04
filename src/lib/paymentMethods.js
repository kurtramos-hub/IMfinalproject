export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "gcash", label: "GCash" },
  { value: "bank_transfer", label: "Bank Transfer" },
];

export const PAYMENT_VALUES = PAYMENT_METHODS.map((m) => m.value);

export function paymentLabel(value) {
  return PAYMENT_METHODS.find((m) => m.value === value)?.label || "";
}

// Where customers pay in cash
export const PAYMENT_ADDRESS = "No. 28 Bangus St., Brgy. Wilfredo Aquino";

// Set these to your real GCash details. While GCASH_NUMBER is empty, the page tells
// customers that our team will send the details.
export const GCASH_NUMBER = "";
export const GCASH_NAME = "";

// Set these to your real bank account. While BANK_ACCOUNT_NUMBER is empty, the page tells
// customers that our team will send the details.
export const BANK_NAME = "";
export const BANK_ACCOUNT_NAME = "";
export const BANK_ACCOUNT_NUMBER = "";

export function validPaymentReference(value) {
  return /^[A-Za-z0-9 -]{4,40}$/.test(String(value || "").trim());
}
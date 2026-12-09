import { DOWNPAYMENT_PERCENT, GAP_HOURS, MIN_DAYS_AHEAD } from "./bookingRules";

// Everything the Help & Support and Terms & Privacy sections show lives here,
// so you can edit the wording in one place.
// The legal text is a DRAFT. Please read it, fix anything that is not true for
// Dorothy's Kitchen, and have the owner approve it.

export const CONTACT = {
  phones: [
    { label: "0910 556 0400", tel: "09105560400" },
    { label: "0915 532 9298", tel: "09155329298" },
  ],
  address: "No. 28 Bangus St., Brgy. Wilfredo Aquino.",
};

const aheadText =
  MIN_DAYS_AHEAD === 1
    ? "at least 1 day ahead, so there are no same-day bookings"
    : `at least ${MIN_DAYS_AHEAD} days ahead`;

// TODO for the owner: replace this with your real cancellation and refund policy.
export const CANCELLATION_POLICY =
  "Please contact us as early as possible if you need to cancel or move your event. Our team will explain how your downpayment is handled depending on how close the event date is.";

export const FAQ = [
  {
    q: "How do I book?",
    a: "Tap Book Now, choose a package, pick your dishes, then enter your number of guests, the date and the start time. We review your booking and confirm it with you.",
  },
  {
    q: "How much is the downpayment?",
    a: `We ask for a ${DOWNPAYMENT_PERCENT}% downpayment of your total. Your booking is confirmed once we receive it, and the balance is settled with our team.`,
  },
  {
    q: "Can I change the number of guests?",
    a: "Yes. Open My bookings and tap Change guests. You can do this while the booking is still pending and your downpayment has not been received. After that, please contact us.",
  },
  {
    q: "Can I book for today?",
    a: `Bookings must be made ${aheadText}.`,
  },
  {
    q: "Why can't I choose some start times?",
    a: `We need ${GAP_HOURS} hours between bookings on the same day, so times close to another booking are not available.`,
  },
  {
    q: "Is transportation free?",
    a: "Transportation is free within a 10 km radius of our location. Beyond that, extra charges apply and depend on the location. Our team will confirm them with you.",
  },
  {
    q: "How do I change my dishes or cancel a booking?",
    a: "Please contact us and our team will help you.",
  },
];

export const TERMS = [
  {
    title: "Bookings",
    text: `Bookings are made online and must be made ${aheadText}. A booking is a request until our team confirms it. Start times must be at least ${GAP_HOURS} hours apart from other bookings on the same day.`,
  },
  {
    title: "Prices and downpayment",
    text: `Your total is the price per head of your package multiplied by your number of guests. A ${DOWNPAYMENT_PERCENT}% downpayment is required, and your booking is confirmed once we receive it. The balance is settled with our team.`,
  },
  {
    title: "Changes to your booking",
    text: "You can change the number of guests online while your booking is pending and the downpayment has not been received. After that, and for any other change such as dishes, please contact us.",
  },
  {
    title: "Service and transportation",
    text: "Outside catering includes 4 hours of service, buffet table set-up with warmers, lamps, utensils and buffet staff. Transportation is free within a 10 km radius of our location. Additional charges apply beyond that and depend on the location.",
  },
  {
    title: "Cancellations and refunds",
    text: CANCELLATION_POLICY,
  },
];

export const PRIVACY = [
  {
    title: "What we collect",
    text: "Your name, email address and phone number, the addresses and payment details (GCash, bank or cash) you choose to save, and the details of your bookings. We never ask for card numbers.",
  },
  {
    title: "How we use it",
    text: "To process and confirm your bookings, to contact you about them, and to show your booking history and notifications in your profile.",
  },
  {
    title: "Who can see it",
    text: "Only the Dorothy's Kitchen team, to serve your booking. We do not sell your information.",
  },
  {
    title: "Your choices",
    text: "You can update your name and phone number, and add or delete your saved addresses and payment details, any time in your profile. To close your account or have your information removed, please contact us.",
  },
];
 
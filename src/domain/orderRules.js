/**
 * Pure business rules for orders: no Express, no database.
 * Keeping them here makes them trivial to unit test.
 */

const STATUSES = Object.freeze(['pending', 'paid', 'shipped', 'cancelled']);

// Allowed status transitions. Terminal states have no outgoing edges.
//
//   pending ──► paid ──► shipped
//      │          │
//      └──────────┴──► cancelled
const TRANSITIONS = Object.freeze({
  pending: Object.freeze(['paid', 'cancelled']),
  paid: Object.freeze(['shipped', 'cancelled']),
  shipped: Object.freeze([]),
  cancelled: Object.freeze([]),
});

// Timestamp field set when an order enters a given status.
const STATUS_TIMESTAMP_FIELD = Object.freeze({
  paid: 'paidAt',
  shipped: 'shippedAt',
  cancelled: 'cancelledAt',
});

function canTransition(from, to) {
  return (TRANSITIONS[from] || []).includes(to);
}

function allowedTransitions(from) {
  return [...(TRANSITIONS[from] || [])];
}

/** Customer and line items can only be changed before payment. */
function isEditable(status) {
  return status === 'pending';
}

/**
 * Money is accepted as a decimal (e.g. 499.99) but all arithmetic is done in
 * integer minor units (paise/cents) so 0.1 + 0.2 style float errors never
 * leak into totals.
 */
function toMinorUnits(amount) {
  return Math.round(amount * 100);
}

function fromMinorUnits(minor) {
  return minor / 100;
}

/** Adds a computed lineTotal to each item. */
function buildLineItems(items) {
  return items.map((item) => ({
    ...item,
    lineTotal: fromMinorUnits(toMinorUnits(item.price) * item.quantity),
  }));
}

function computeTotals(items) {
  const totalMinor = items.reduce(
    (sum, item) => sum + toMinorUnits(item.price) * item.quantity,
    0,
  );
  const itemCount = items.reduce((n, item) => n + item.quantity, 0);
  return { itemCount, totalAmount: fromMinorUnits(totalMinor) };
}

module.exports = {
  STATUSES,
  TRANSITIONS,
  STATUS_TIMESTAMP_FIELD,
  canTransition,
  allowedTransitions,
  isEditable,
  toMinorUnits,
  buildLineItems,
  computeTotals,
};

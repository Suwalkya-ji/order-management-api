const {
  STATUSES,
  canTransition,
  allowedTransitions,
  isEditable,
  buildLineItems,
  computeTotals,
} = require('../../src/domain/orderRules');

describe('order status transitions', () => {
  test.each([
    ['pending', 'paid'],
    ['pending', 'cancelled'],
    ['paid', 'shipped'],
    ['paid', 'cancelled'],
  ])('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  test.each([
    ['pending', 'shipped'], // cannot ship before payment
    ['paid', 'pending'], // no going backwards
    ['shipped', 'cancelled'], // too late to cancel
    ['shipped', 'paid'],
    ['cancelled', 'pending'],
    ['cancelled', 'paid'],
    ['pending', 'pending'], // same status is not a transition
  ])('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  test('shipped and cancelled are terminal', () => {
    expect(allowedTransitions('shipped')).toEqual([]);
    expect(allowedTransitions('cancelled')).toEqual([]);
  });

  test('unknown statuses have no transitions', () => {
    expect(canTransition('refunded', 'paid')).toBe(false);
    expect(allowedTransitions('refunded')).toEqual([]);
  });

  test('allowedTransitions returns a copy that cannot corrupt the rules', () => {
    allowedTransitions('pending').push('shipped');
    expect(canTransition('pending', 'shipped')).toBe(false);
  });

  test('every status is covered by the transition table', () => {
    STATUSES.forEach((s) => expect(Array.isArray(allowedTransitions(s))).toBe(true));
  });
});

describe('isEditable', () => {
  test('only pending orders are editable', () => {
    expect(isEditable('pending')).toBe(true);
    ['paid', 'shipped', 'cancelled'].forEach((s) => expect(isEditable(s)).toBe(false));
  });
});

describe('totals', () => {
  test('computes item count and total amount', () => {
    const items = [
      { productId: 'A', quantity: 2, price: 2499.5 },
      { productId: 'B', quantity: 1, price: 1299 },
    ];
    expect(computeTotals(items)).toEqual({ itemCount: 3, totalAmount: 6298 });
  });

  test('avoids floating point errors', () => {
    // In plain floats, 0.1 + 0.2 = 0.30000000000000004 and 3 * 19.99 = 59.97000000000001
    expect(computeTotals([
      { productId: 'A', quantity: 1, price: 0.1 },
      { productId: 'B', quantity: 1, price: 0.2 },
    ]).totalAmount).toBe(0.3);
    expect(computeTotals([{ productId: 'A', quantity: 3, price: 19.99 }]).totalAmount).toBe(59.97);
  });

  test('free items are allowed', () => {
    expect(computeTotals([{ productId: 'GIFT', quantity: 1, price: 0 }])).toEqual({ itemCount: 1, totalAmount: 0 });
  });

  test('buildLineItems adds a line total without dropping fields', () => {
    const [line] = buildLineItems([{ productId: 'A', name: 'Shirt', quantity: 3, price: 19.99 }]);
    expect(line).toEqual({ productId: 'A', name: 'Shirt', quantity: 3, price: 19.99, lineTotal: 59.97 });
  });
});

const mongoose = require('mongoose');
const Order = require('../models/order.model');
const { badRequest, notFound, conflict } = require('../errors');
const {
  STATUS_TIMESTAMP_FIELD,
  canTransition,
  allowedTransitions,
  isEditable,
  buildLineItems,
  computeTotals,
} = require('../domain/orderRules');

const AFTER = { returnDocument: 'after', runValidators: true };

function assertValidId(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('INVALID_ID', `"${id}" is not a valid order id.`);
  }
}

async function createOrder(input) {
  const items = buildLineItems(input.items);
  return Order.create({
    customer: input.customer,
    items,
    ...computeTotals(items),
    status: 'pending',
  });
}

async function getOrder(id) {
  assertValidId(id);
  const order = await Order.findById(id);
  if (!order) throw notFound(`Order ${id} was not found.`);
  return order;
}

async function listOrders({ status, page, limit }) {
  const filter = {};
  if (status) filter.status = status;

  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Order.countDocuments(filter),
  ]);

  return {
    orders,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
}

/**
 * Every write below is a compare-and-set: the update only applies if the
 * order is still in the status we checked. If a concurrent request changed
 * it in between (say, "ship" and "cancel" racing), the second one gets a 409
 * instead of silently overwriting the first.
 */
function concurrentModification() {
  return conflict(
    'CONCURRENT_MODIFICATION',
    'The order was changed by another request. Fetch it again and retry.',
  );
}

async function transitionStatus(id, to, { reason } = {}) {
  const order = await getOrder(id);
  const from = order.status;

  if (!canTransition(from, to)) {
    throw conflict('INVALID_STATUS_TRANSITION', `Cannot change order status from "${from}" to "${to}".`, {
      from,
      to,
      allowed: allowedTransitions(from),
    });
  }

  const set = { status: to, [STATUS_TIMESTAMP_FIELD[to]]: new Date() };
  if (reason) set.cancellationReason = reason;

  const updated = await Order.findOneAndUpdate({ _id: id, status: from }, { $set: set }, AFTER);
  if (!updated) throw concurrentModification();
  return updated;
}

async function updateOrder(id, input) {
  if (input.status) return transitionStatus(id, input.status);

  const order = await getOrder(id);
  if (!isEditable(order.status)) {
    throw conflict(
      'ORDER_NOT_EDITABLE',
      `Order details can only be changed while the order is pending (current status: "${order.status}").`,
    );
  }

  const set = {};
  if (input.customer) set.customer = input.customer;
  if (input.items) {
    set.items = buildLineItems(input.items);
    Object.assign(set, computeTotals(set.items));
  }

  const updated = await Order.findOneAndUpdate({ _id: id, status: 'pending' }, { $set: set }, AFTER);
  if (!updated) throw concurrentModification();
  return updated;
}

async function cancelOrder(id, { reason } = {}) {
  return transitionStatus(id, 'cancelled', { reason });
}

module.exports = { createOrder, getOrder, listOrders, updateOrder, cancelOrder };

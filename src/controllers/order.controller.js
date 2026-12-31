const orderService = require('../services/order.service');

async function create(req, res) {
  const order = await orderService.createOrder(req.validated.body);
  res
    .status(201)
    .location(`${req.baseUrl}/${order.id}`)
    .json({ data: order.toJSON() });
}

async function list(req, res) {
  const { orders, pagination } = await orderService.listOrders(req.validated.query);
  res.json({ data: orders.map((o) => o.toJSON()), pagination });
}

async function get(req, res) {
  const order = await orderService.getOrder(req.params.id);
  res.json({ data: order.toJSON() });
}

async function update(req, res) {
  const order = await orderService.updateOrder(req.params.id, req.validated.body);
  res.json({ data: order.toJSON() });
}

async function cancel(req, res) {
  const order = await orderService.cancelOrder(req.params.id, req.validated.body);
  res.json({ data: order.toJSON() });
}

module.exports = { create, list, get, update, cancel };

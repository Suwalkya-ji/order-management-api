const mongoose = require('mongoose');
const Order = require('./models/order.model');
const IdempotencyKey = require('./models/idempotencyKey.model');

async function connectDB(uri) {
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10_000 });
  // Wait for indexes (notably the unique idempotency index) before serving traffic.
  await Promise.all([Order.init(), IdempotencyKey.init()]);
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
}

function isDbConnected() {
  return mongoose.connection.readyState === 1;
}

module.exports = { connectDB, disconnectDB, isDbConnected };

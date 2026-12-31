const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { connectDB, disconnectDB } = require('../src/db');

let mongo;

/** Starts a throwaway in-memory MongoDB for one test file. */
async function startDb() {
  mongo = await MongoMemoryServer.create();
  await connectDB(mongo.getUri());
}

async function clearDb() {
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

async function stopDb() {
  await disconnectDB();
  if (mongo) await mongo.stop();
}

const API_KEY = 'test-key-1';
const OTHER_API_KEY = 'test-key-2';

function validOrder(overrides = {}) {
  return {
    customer: { name: 'Aarav Mehta', email: 'Aarav@Example.com' },
    items: [
      { productId: 'SKU-LINEN-SHIRT-M', name: 'Linen Shirt (M)', quantity: 2, price: 2499.5 },
      { productId: 'SKU-SILK-SCARF', name: 'Silk Scarf', quantity: 1, price: 1299 },
    ],
    ...overrides,
  };
}

module.exports = { startDb, clearDb, stopDb, API_KEY, OTHER_API_KEY, validOrder };

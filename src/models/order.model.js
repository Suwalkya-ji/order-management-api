const mongoose = require('mongoose');
const { STATUSES } = require('../domain/orderRules');

const { Schema } = mongoose;

const customerSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
  },
  { _id: false },
);

const lineItemSchema = new Schema(
  {
    productId: { type: String, required: true },
    name: { type: String },
    quantity: { type: Number, required: true, min: 1 },
    price: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    customer: { type: customerSchema, required: true },
    items: {
      type: [lineItemSchema],
      validate: [(v) => Array.isArray(v) && v.length > 0, 'an order needs at least one item'],
    },
    itemCount: { type: Number, required: true, min: 1 },
    totalAmount: { type: Number, required: true, min: 0 },
    status: { type: String, enum: STATUSES, default: 'pending', required: true },
    paidAt: { type: Date },
    shippedAt: { type: Date },
    cancelledAt: { type: Date },
    cancellationReason: { type: String },
  },
  {
    timestamps: true, // createdAt / updatedAt
    toJSON: {
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        return ret;
      },
    },
  },
);

// Supports the list endpoint's status filter, newest first.
orderSchema.index({ status: 1, createdAt: -1 });

module.exports = mongoose.models.Order || mongoose.model('Order', orderSchema);

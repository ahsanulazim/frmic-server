import mongoose, { Schema, type InferSchemaType } from "mongoose";

const orderAddressSchema = new Schema(
  {
    country: { type: String, required: true, trim: true, default: "Bangladesh" },
    address: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    thana: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const orderItemSchema = new Schema(
  {
    productId: { type: Schema.Types.ObjectId, ref: "Product", required: true },
    variantId: { type: String, trim: true, default: undefined },
    title: { type: String, required: true, trim: true },
    sku: { type: String, trim: true, default: "" },
    image: { type: String, trim: true, default: "" },
    variantOptions: { type: Map, of: String, default: undefined },
    quantity: { type: Number, required: true, min: 1 },
    unitPrice: { type: Number, required: true, min: 0 },
    lineTotal: { type: Number, required: true, min: 0 },
  },
  { _id: false },
);

const orderSchema = new Schema(
  {
    orderNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: undefined,
      index: true,
    },
    customer: {
      fullName: { type: String, required: true, trim: true },
      companyName: { type: String, trim: true, default: "" },
      email: { type: String, required: true, trim: true, lowercase: true },
      phone: { type: String, required: true, trim: true },
    },
    shippingAddress: { type: orderAddressSchema, required: true },
    billingAddress: { type: orderAddressSchema, required: true },
    deliveryAddressType: {
      type: String,
      enum: ["same", "different"],
      default: "same",
    },
    items: {
      type: [orderItemSchema],
      required: true,
      validate: {
        validator: (val: unknown[]) => Array.isArray(val) && val.length > 0,
        message: "Order must contain at least one item",
      },
    },
    paymentMethod: {
      type: String,
      enum: ["cash_on_delivery"],
      default: "cash_on_delivery",
    },
    paymentStatus: {
      type: String,
      enum: ["unpaid", "paid", "refunded"],
      default: "unpaid",
    },
    orderStatus: {
      type: String,
      enum: [
        "pending",
        "confirmed",
        "processing",
        "shipped",
        "delivered",
        "cancelled",
      ],
      default: "pending",
    },
    totalItems: { type: Number, required: true, min: 1 },
    subtotal: { type: Number, required: true, min: 0 },
    shippingFee: { type: Number, required: true, min: 0, default: 0 },
    taxes: { type: Number, required: true, min: 0, default: 0 },
    couponDiscount: { type: Number, required: true, min: 0, default: 0 },
    total: { type: Number, required: true, min: 0 },
  },
  { timestamps: true },
);

export type IOrder = InferSchemaType<typeof orderSchema>;

export const Order = mongoose.model<IOrder>("Order", orderSchema);

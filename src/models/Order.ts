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

export const ORDER_STATUS_VALUES = [
  "order_placed",
  "accepted",
  "in_progress",
  "on_the_way",
  "delivered",
  "cancelled",
] as const;

export type OrderStatusValue = (typeof ORDER_STATUS_VALUES)[number];

export const STATUS_TIMESTAMP_FIELD: Record<
  OrderStatusValue,
  keyof NonNullable<IOrder["statusTimestamps"]>
> = {
  order_placed: "orderPlacedAt",
  accepted: "acceptedAt",
  in_progress: "inProgressAt",
  on_the_way: "onTheWayAt",
  delivered: "deliveredAt",
  cancelled: "cancelledAt",
};

const statusTimestampsSchema = new Schema(
  {
    orderPlacedAt: { type: Date },
    acceptedAt: { type: Date },
    inProgressAt: { type: Date },
    onTheWayAt: { type: Date },
    deliveredAt: { type: Date },
    cancelledAt: { type: Date },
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
      email: { type: String, trim: true, lowercase: true, default: "" },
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
    trafficSource: {
      type: String,
      enum: ["facebook", "google", "youtube", "organic"],
      default: "organic",
      index: true,
    },
    utmCampaign: {
      type: String,
      trim: true,
      default: "",
    },
    paymentStatus: {
      type: String,
      enum: ["unpaid", "paid", "refunded"],
      default: "unpaid",
    },
    orderStatus: {
      type: String,
      enum: ORDER_STATUS_VALUES,
      default: "order_placed",
    },
    statusTimestamps: {
      type: statusTimestampsSchema,
      default: () => ({ orderPlacedAt: new Date() }),
    },
    totalItems: { type: Number, required: true, min: 1 },
    subtotal: { type: Number, required: true, min: 0 },
    shippingFee: { type: Number, required: true, min: 0, default: 0 },
    taxes: { type: Number, required: true, min: 0, default: 0 },
    couponDiscount: { type: Number, required: true, min: 0, default: 0 },
    total: { type: Number, required: true, min: 0 },
    courier: {
      type: new Schema(
        {
          provider: {
            type: String,
            enum: ["steadfast"],
            default: "steadfast",
          },
          consignmentId: { type: Number, index: true },
          trackingCode: { type: String, trim: true, index: true },
          invoice: { type: String, trim: true },
          status: { type: String, trim: true },
          returnStatus: { type: String, trim: true },
          deliveryCharge: { type: Number, default: 0 },
          codAmount: { type: Number, default: 0 },
          trackingMessage: { type: String, trim: true, default: "" },
          bookedAt: { type: Date },
          lastSyncedAt: { type: Date },
          trackingHistory: {
            type: [
              new Schema(
                {
                  status: { type: String, trim: true, default: "" },
                  message: { type: String, trim: true, default: "" },
                  updatedAt: { type: Date, default: Date.now },
                },
                { _id: false },
              ),
            ],
            default: [],
          },
        },
        { _id: false },
      ),
      default: undefined,
    },
  },
  { timestamps: true },
);

export type IOrder = InferSchemaType<typeof orderSchema>;

export const applyOrderStatusUpdate = (
  order: {
    orderStatus: OrderStatusValue;
    statusTimestamps?:
      | {
          orderPlacedAt?: Date | null;
          acceptedAt?: Date | null;
          inProgressAt?: Date | null;
          onTheWayAt?: Date | null;
          deliveredAt?: Date | null;
          cancelledAt?: Date | null;
        }
      | null;
  },
  nextStatus: OrderStatusValue,
  at: Date = new Date(),
) => {
  order.orderStatus = nextStatus;
  if (!order.statusTimestamps) {
    order.statusTimestamps = {};
  }
  const tsField = STATUS_TIMESTAMP_FIELD[nextStatus];
  order.statusTimestamps[tsField] = at;
};

export const Order = mongoose.model<IOrder>("Order", orderSchema);

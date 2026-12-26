import mongoose, { Schema, type InferSchemaType } from "mongoose";

const shippingZoneSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    districts: {
      type: [String],
      default: [],
    },
    baseRate: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    baseWeightGrams: {
      type: Number,
      required: true,
      min: 0,
      default: 1000,
    },
    extraWeightStepGrams: {
      type: Number,
      required: true,
      min: 1,
      default: 1000,
    },
    extraWeightRate: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
    },
    estimatedDays: {
      type: String,
      trim: true,
      default: "",
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    sortOrder: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true },
);

shippingZoneSchema.index({ isActive: 1, sortOrder: 1 });

export type IShippingZone = InferSchemaType<typeof shippingZoneSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ShippingZone = mongoose.model<IShippingZone>(
  "ShippingZone",
  shippingZoneSchema,
);

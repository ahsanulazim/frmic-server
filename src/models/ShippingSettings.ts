import mongoose, { Schema, type InferSchemaType } from "mongoose";

const shippingSettingsSchema = new Schema(
  {
    key: {
      type: String,
      default: "default",
      unique: true,
    },
    defaultBaseRate: {
      type: Number,
      required: true,
      min: 0,
      default: 120,
    },
    defaultBaseWeightGrams: {
      type: Number,
      required: true,
      min: 0,
      default: 1000,
    },
    defaultExtraWeightStepGrams: {
      type: Number,
      required: true,
      min: 1,
      default: 1000,
    },
    defaultExtraWeightRate: {
      type: Number,
      required: true,
      min: 0,
      default: 20,
    },
  },
  { timestamps: true },
);

export type IShippingSettings = InferSchemaType<typeof shippingSettingsSchema> & {
  _id: mongoose.Types.ObjectId;
};

export const ShippingSettings = mongoose.model<IShippingSettings>(
  "ShippingSettings",
  shippingSettingsSchema,
);

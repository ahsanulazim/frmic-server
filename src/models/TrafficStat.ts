import mongoose, { Schema, type InferSchemaType } from "mongoose";

export const TRAFFIC_SOURCE_VALUES = [
  "facebook",
  "google",
  "youtube",
  "organic",
] as const;

export type TrafficSourceValue = (typeof TRAFFIC_SOURCE_VALUES)[number];

const trafficStatSchema = new Schema(
  {
    date: {
      type: String, // YYYY-MM-DD in Asia/Dhaka (UTC+6)
      required: true,
      unique: true,
      index: true,
    },
    facebook: { type: Number, default: 0, min: 0 },
    google: { type: Number, default: 0, min: 0 },
    youtube: { type: Number, default: 0, min: 0 },
    organic: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
);

export type ITrafficStat = InferSchemaType<typeof trafficStatSchema>;

export const TrafficStat = mongoose.model<ITrafficStat>(
  "TrafficStat",
  trafficStatSchema,
);

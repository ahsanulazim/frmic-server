import mongoose, { Schema, type Document } from "mongoose";

export interface IOrderOtp extends Document {
  phone: string;
  otpHash: string;
  attempts: number;
  resendCount: number;
  lastSentAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const orderOtpSchema = new Schema<IOrderOtp>(
  {
    phone: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    otpHash: {
      type: String,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    resendCount: {
      type: Number,
      default: 0,
    },
    lastSentAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  { timestamps: true },
);

// Automatically remove expired OTP documents from MongoDB
orderOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const OrderOtp =
  mongoose.models.OrderOtp ||
  mongoose.model<IOrderOtp>("OrderOtp", orderOtpSchema);

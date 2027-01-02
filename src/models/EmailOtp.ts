import mongoose, { Schema, type Document } from "mongoose";

export interface IEmailOtp extends Document {
  email: string;
  otpHash: string;
  attempts: number;
  resendCount: number;
  lastSentAt: Date;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const emailOtpSchema = new Schema<IEmailOtp>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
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
emailOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const EmailOtp =
  mongoose.models.EmailOtp ||
  mongoose.model<IEmailOtp>("EmailOtp", emailOtpSchema);

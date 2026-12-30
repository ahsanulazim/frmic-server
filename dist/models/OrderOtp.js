import mongoose, { Schema } from "mongoose";
const orderOtpSchema = new Schema({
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
}, { timestamps: true });
// Automatically remove expired OTP documents from MongoDB
orderOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const OrderOtp = mongoose.models.OrderOtp ||
    mongoose.model("OrderOtp", orderOtpSchema);

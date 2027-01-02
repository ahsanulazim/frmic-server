import mongoose, { Schema } from "mongoose";
const emailOtpSchema = new Schema({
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
}, { timestamps: true });
// Automatically remove expired OTP documents from MongoDB
emailOtpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const EmailOtp = mongoose.models.EmailOtp ||
    mongoose.model("EmailOtp", emailOtpSchema);

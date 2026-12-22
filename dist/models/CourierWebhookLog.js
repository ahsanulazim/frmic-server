import mongoose, { Schema } from "mongoose";
const courierWebhookLogSchema = new Schema({
    idempotencyKey: {
        type: String,
        required: true,
        unique: true,
        trim: true,
    },
    notificationType: {
        type: String,
        required: true,
        trim: true,
        index: true,
    },
    consignmentId: {
        type: Number,
        default: undefined,
        index: true,
    },
    invoice: {
        type: String,
        trim: true,
        default: undefined,
    },
    payload: {
        type: Schema.Types.Mixed,
        required: true,
    },
    processedAt: {
        type: Date,
        default: Date.now,
        expires: 60 * 60 * 24 * 14, // Auto-expire after 14 days
    },
}, { timestamps: true });
export const CourierWebhookLog = mongoose.model("CourierWebhookLog", courierWebhookLogSchema);

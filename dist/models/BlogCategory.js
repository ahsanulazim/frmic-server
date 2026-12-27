import mongoose, { Schema } from "mongoose";
const blogCategorySchema = new Schema({
    name: { type: String, required: true, trim: true },
    slug: {
        type: String,
        required: true,
        unique: true,
        lowercase: true,
        trim: true,
    },
    description: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
}, { timestamps: true });
blogCategorySchema.index({ isActive: 1, name: 1 });
export const BlogCategory = mongoose.model("BlogCategory", blogCategorySchema);

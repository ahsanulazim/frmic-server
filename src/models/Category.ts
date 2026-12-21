import mongoose, { Schema, type InferSchemaType } from "mongoose";

const categoryImageSchema = new Schema(
  {
    url: { type: String, trim: true, default: "" },
    publicId: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const categorySchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    parent: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      default: null,
    },
    description: { type: String, trim: true, default: "" },
    image: { type: categoryImageSchema, default: () => ({ url: "", publicId: "" }) },
    isActive: { type: Boolean, default: true },
    sortOrder: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

categorySchema.index({ parent: 1, sortOrder: 1, name: 1 });
categorySchema.index({ isActive: 1, sortOrder: 1 });

export type ICategory = InferSchemaType<typeof categorySchema> & {
  _id: string;
};
export const Category = mongoose.model("Category", categorySchema);

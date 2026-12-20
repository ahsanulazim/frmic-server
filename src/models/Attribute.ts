import mongoose, { Schema, type InferSchemaType } from "mongoose";

const attributeTermSchema = new Schema(
  {
    label: { type: String, required: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    colorHex: { type: String, trim: true, default: "" },
    imageUrl: { type: String, trim: true, default: "" },
    publicId: { type: String, trim: true, default: "" },
  },
  { _id: true },
);

const attributeSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    type: {
      type: String,
      enum: ["text", "color", "image"],
      default: "text",
    },
    terms: { type: [attributeTermSchema], default: [] },
    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export type IAttribute = InferSchemaType<typeof attributeSchema> & {
  _id: string;
};
export const Attribute = mongoose.model("Attribute", attributeSchema);

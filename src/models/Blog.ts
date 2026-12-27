import mongoose, { Schema, type InferSchemaType } from "mongoose";

const blogCoverImageSchema = new Schema(
  {
    url: { type: String, trim: true, default: "" },
    publicId: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const blogAuthorSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: "User" },
    name: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const blogSeoSchema = new Schema(
  {
    metaTitle: { type: String, trim: true, default: "" },
    metaDescription: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const blogSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    excerpt: { type: String, trim: true, default: "" },
    content: { type: String, default: "" },
    coverImage: {
      type: blogCoverImageSchema,
      default: () => ({ url: "", publicId: "" }),
    },
    category: {
      type: Schema.Types.ObjectId,
      ref: "BlogCategory",
      default: null,
    },
    tags: { type: [String], default: [] },
    status: {
      type: String,
      enum: ["draft", "published"],
      default: "draft",
    },
    isFeatured: { type: Boolean, default: false },
    author: {
      type: blogAuthorSchema,
      default: () => ({ name: "" }),
    },
    readingTime: { type: Number, default: 1, min: 1 },
    seo: {
      type: blogSeoSchema,
      default: () => ({ metaTitle: "", metaDescription: "" }),
    },
    publishedAt: { type: Date, default: null },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

blogSchema.index({ status: 1, publishedAt: -1 });
blogSchema.index({ category: 1, status: 1 });
blogSchema.index({ createdAt: -1 });

export type IBlog = InferSchemaType<typeof blogSchema> & {
  _id: string;
};
export const Blog = mongoose.model("Blog", blogSchema);

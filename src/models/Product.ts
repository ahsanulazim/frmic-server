import mongoose, { Schema, type InferSchemaType } from "mongoose";

const productImageSchema = new Schema(
  {
    url: { type: String, required: true, trim: true },
    publicId: { type: String, trim: true },
    alt: { type: String, trim: true, default: "" },
    isPrimary: { type: Boolean, default: false },
    order: { type: Number, default: 0 },
  },
  { _id: false },
);

const variantOptionTermSchema = new Schema(
  {
    label: { type: String, required: true, trim: true },
    colorHex: { type: String, trim: true, default: "" },
    imageUrl: { type: String, trim: true, default: "" },
  },
  { _id: false },
);

const variantOptionSchema = new Schema(
  {
    attributeId: { type: Schema.Types.ObjectId, ref: "Attribute", default: undefined },
    name: { type: String, required: true, trim: true },
    type: {
      type: String,
      enum: ["text", "color", "image"],
      default: "text",
    },
    usedForVariations: { type: Boolean, default: true },
    values: { type: [String], default: [] },
    terms: { type: [variantOptionTermSchema], default: [] },
  },
  { _id: false },
);

const productVariantSchema = new Schema(
  {
    sku: { type: String, required: true, trim: true },
    options: { type: Map, of: String, required: true },
    regularPrice: { type: Number, required: true, min: 0 },
    salePrice: { type: Number, min: 0, default: undefined },
    costPrice: { type: Number, min: 0, default: undefined },
    stock: { type: Number, min: 0, default: undefined },
    image: { type: String, trim: true, default: undefined },
    weightGrams: { type: Number, min: 0, default: undefined },
    dimensions: {
      length: { type: Number, min: 0, default: undefined },
      width: { type: Number, min: 0, default: undefined },
      height: { type: Number, min: 0, default: undefined },
    },
    description: { type: String, trim: true, default: "" },
    isActive: { type: Boolean, default: true },
  },
  { _id: true },
);

const specificationSchema = new Schema(
  {
    key: { type: String, required: true, trim: true },
    value: { type: String, required: true, trim: true },
  },
  { _id: false },
);

const productSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    subtitle: { type: String, trim: true, default: "" },
    description: { type: String, default: "" },
    productType: { type: String, trim: true, default: "Framed Poster" },
    brand: { type: String, trim: true, default: "Framic" },

    status: {
      type: String,
      enum: ["draft", "published", "scheduled", "archived"],
      default: "draft",
    },
    visibility: {
      type: String,
      enum: ["public", "hidden", "featured"],
      default: "public",
    },
    isFeatured: { type: Boolean, default: false },
    publishedAt: { type: Date, default: undefined },

    images: { type: [productImageSchema], default: [] },
    videoUrl: { type: String, trim: true, default: "" },

    // Pricing in BDT
    regularPrice: { type: Number, required: true, min: 0 },
    salePrice: { type: Number, min: 0, default: undefined },
    costPrice: { type: Number, min: 0, default: undefined },
    saleStartDate: { type: Date, default: undefined },
    saleEndDate: { type: Date, default: undefined },

    // Variants
    hasVariants: { type: Boolean, default: false },
    variantOptions: { type: [variantOptionSchema], default: [] },
    variants: { type: [productVariantSchema], default: [] },

    // Specifications
    specifications: { type: [specificationSchema], default: [] },

    // Inventory & Shipping
    sku: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      default: undefined,
    },
    barcode: { type: String, trim: true, default: "" },
    trackQuantity: { type: Boolean, default: true },
    stock: { type: Number, default: 0, min: 0 },
    lowStockThreshold: { type: Number, default: 5, min: 0 },
    allowBackorder: { type: Boolean, default: false },
    weightGrams: { type: Number, min: 0, default: undefined },
    dimensions: {
      length: { type: Number, min: 0, default: undefined },
      width: { type: Number, min: 0, default: undefined },
      height: { type: Number, min: 0, default: undefined },
    },
    freeShipping: { type: Boolean, default: false },
    isFragile: { type: Boolean, default: true },

    // Organization
    category: { type: String, required: true, trim: true },
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      default: undefined,
    },
    subcategory: { type: String, trim: true, default: "" },
    subcategoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      default: undefined,
    },
    collections: { type: [String], default: [] },
    tags: { type: [String], default: [] },

    // Reviews Summary
    averageRating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },

    // SEO
    seo: {
      metaTitle: { type: String, trim: true, default: "" },
      metaDescription: { type: String, trim: true, default: "" },
      ogImage: { type: String, trim: true, default: "" },
    },

    createdBy: { type: Schema.Types.ObjectId, ref: "User" },
    updatedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

productSchema.index({ status: 1, visibility: 1, createdAt: -1 });
productSchema.index({ category: 1, subcategory: 1 });
productSchema.index({ categoryId: 1, subcategoryId: 1 });
productSchema.index({ collections: 1 });
productSchema.index({
  title: "text",
  subtitle: "text",
  tags: "text",
  category: "text",
  sku: "text",
});

export type IProduct = InferSchemaType<typeof productSchema> & { _id: string };
export const Product = mongoose.model("Product", productSchema);

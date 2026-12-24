import mongoose, { Schema, type InferSchemaType } from "mongoose";

const savedAddressSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true },
    companyName: { type: String, trim: true, default: "" },
    country: { type: String, required: true, trim: true, default: "Bangladesh" },
    address: { type: String, required: true, trim: true },
    district: { type: String, required: true, trim: true },
    thana: { type: String, trim: true, default: "" },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
  },
  { _id: true, timestamps: true },
);

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    emailVerified: { type: Boolean, required: true, default: false },
    phone: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
      default: undefined,
    },
    role: {
      type: String,
      enum: ["customer", "member", "admin"],
      default: "customer",
    },
    orders: { type: Number, default: 0, min: 0 },
    totalSpend: { type: Number, default: 0, min: 0 },
    firebaseUid: { type: String, required: true, unique: true },
    avatar: { type: String, trim: true, default: "" },
    avatarPublicId: { type: String, trim: true, default: "" },
    savedAddresses: { type: [savedAddressSchema], default: [] },
    recentSearches: { type: [String], default: [] },
  },
  { timestamps: true },
);

export type IUser = InferSchemaType<typeof userSchema> & { _id: string };
export const User = mongoose.model("User", userSchema);

// Ensure existing non-sparse `phone_1` index in MongoDB is replaced with sparse unique index
mongoose.connection.once("open", () => {
  User.syncIndexes().catch((err) => {
    console.error("Failed to sync User indexes:", err);
  });
});

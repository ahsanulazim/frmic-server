import mongoose, { Schema, type InferSchemaType } from "mongoose";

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

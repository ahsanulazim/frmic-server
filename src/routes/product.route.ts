import { Router } from "express";
import {
  checkSlugAvailability,
  createProduct,
  deleteProduct,
  getAllProducts,
  getProductById,
  getProductBySlug,
  updateProduct,
} from "../controllers/product.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const productRouter = Router();

productRouter.get("/check-slug", checkSlugAvailability);
productRouter.get("/get-all", getAllProducts);
productRouter.get("/by-slug/:slug", getProductBySlug);
productRouter.get("/get-product/:id", getProductById);

productRouter.post(
  "/create-product",
  requireAuth,
  requireRole("admin", "member"),
  createProduct,
);

productRouter.patch(
  "/edit-product/:id",
  requireAuth,
  requireRole("admin", "member"),
  updateProduct,
);

productRouter.delete(
  "/delete-product/:id",
  requireAuth,
  requireRole("admin"),
  deleteProduct,
);

export default productRouter;

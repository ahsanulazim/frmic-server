import { Router } from "express";
import {
  createCategory,
  deleteCategory,
  getAllCategories,
  updateCategory,
} from "../controllers/category.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const categoryRouter = Router();

categoryRouter.get("/", getAllCategories);

categoryRouter.post(
  "/",
  requireAuth,
  requireRole("admin", "member"),
  createCategory,
);

categoryRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin", "member"),
  updateCategory,
);

categoryRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
  deleteCategory,
);

export default categoryRouter;

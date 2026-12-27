import { Router } from "express";
import {
  createBlogCategory,
  deleteBlogCategory,
  getAllBlogCategories,
  updateBlogCategory,
} from "../controllers/blogCategory.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const blogCategoryRouter = Router();

blogCategoryRouter.get("/", getAllBlogCategories);

blogCategoryRouter.post(
  "/",
  requireAuth,
  requireRole("admin", "member"),
  createBlogCategory,
);

blogCategoryRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin", "member"),
  updateBlogCategory,
);

blogCategoryRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
  deleteBlogCategory,
);

export default blogCategoryRouter;

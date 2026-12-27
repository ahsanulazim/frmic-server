import { Router } from "express";
import { createBlogCategory, deleteBlogCategory, getAllBlogCategories, updateBlogCategory, } from "../controllers/blogCategory.controller.js";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.js";
const blogCategoryRouter = Router();
blogCategoryRouter.get("/", getAllBlogCategories);
blogCategoryRouter.post("/", requireAuth, requireRole("admin", "member"), createBlogCategory);
blogCategoryRouter.patch("/:id", requireAuth, requireRole("admin", "member"), updateBlogCategory);
blogCategoryRouter.delete("/:id", requireAuth, requireRole("admin"), deleteBlogCategory);
export default blogCategoryRouter;

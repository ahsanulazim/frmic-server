import { Router } from "express";
import {
  createBlog,
  deleteBlog,
  getAdminBlogById,
  getAdminBlogs,
  updateBlog,
} from "../controllers/blog.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const blogRouter = Router();

blogRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin", "member"),
  getAdminBlogs,
);

blogRouter.get(
  "/admin/:id",
  requireAuth,
  requireRole("admin", "member"),
  getAdminBlogById,
);

blogRouter.post(
  "/",
  requireAuth,
  requireRole("admin", "member"),
  createBlog,
);

blogRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin", "member"),
  updateBlog,
);

blogRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
  deleteBlog,
);

export default blogRouter;

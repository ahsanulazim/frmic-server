import { Router } from "express";
import {
  createReview,
  deleteAdminReview,
  getAdminReviews,
  getProductReviews,
  updateReviewStatus,
} from "../controllers/review.controller.ts";
import {
  optionalAuth,
  requireAuth,
  requireRole,
} from "../middlewares/auth.middleware.ts";

const reviewRouter = Router();

// Admin routes
reviewRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin", "member"),
  getAdminReviews,
);
reviewRouter.patch(
  "/admin/:reviewId/status",
  requireAuth,
  requireRole("admin", "member"),
  updateReviewStatus,
);
reviewRouter.delete(
  "/admin/:reviewId",
  requireAuth,
  requireRole("admin", "member"),
  deleteAdminReview,
);

// Public & customer routes
reviewRouter.get("/product/:productId", optionalAuth, getProductReviews);
reviewRouter.post("/", requireAuth, createReview);

export default reviewRouter;

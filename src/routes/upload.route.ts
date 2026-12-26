import { Router } from "express";
import {
  deleteCloudinaryImage,
  getAvatarCloudinarySignature,
  getCloudinarySignature,
  getReviewCloudinarySignature,
} from "../controllers/upload.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const uploadRouter = Router();

uploadRouter.post(
  "/avatar-signature",
  requireAuth,
  getAvatarCloudinarySignature,
);

uploadRouter.post(
  "/review-signature",
  requireAuth,
  getReviewCloudinarySignature,
);

uploadRouter.post(
  "/cloudinary-signature",
  requireAuth,
  requireRole("admin", "member"),
  getCloudinarySignature,
);

uploadRouter.post(
  "/cloudinary-delete",
  requireAuth,
  requireRole("admin", "member"),
  deleteCloudinaryImage,
);

export default uploadRouter;

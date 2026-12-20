import { Router } from "express";
import {
  addAttributeTerm,
  createAttribute,
  deleteAttribute,
  getAllAttributes,
  updateAttribute,
} from "../controllers/attribute.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const attributeRouter = Router();

attributeRouter.get("/", getAllAttributes);

attributeRouter.post(
  "/",
  requireAuth,
  requireRole("admin", "member"),
  createAttribute,
);

attributeRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin", "member"),
  updateAttribute,
);

attributeRouter.post(
  "/:id/terms",
  requireAuth,
  requireRole("admin", "member"),
  addAttributeTerm,
);

attributeRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin"),
  deleteAttribute,
);

export default attributeRouter;

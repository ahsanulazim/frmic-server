import { Router } from "express";
import {
  createShippingZone,
  deleteShippingZone,
  getAdminShippingConfig,
  getPublicShippingConfig,
  seedDefaultShippingZones,
  updateShippingSettings,
  updateShippingZone,
} from "../controllers/shipping.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const shippingRouter = Router();

shippingRouter.get("/config", getPublicShippingConfig);

shippingRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin", "member"),
  getAdminShippingConfig,
);

shippingRouter.post(
  "/zones",
  requireAuth,
  requireRole("admin", "member"),
  createShippingZone,
);

shippingRouter.post(
  "/zones/seed-defaults",
  requireAuth,
  requireRole("admin", "member"),
  seedDefaultShippingZones,
);

shippingRouter.patch(
  "/zones/:id",
  requireAuth,
  requireRole("admin", "member"),
  updateShippingZone,
);

shippingRouter.delete(
  "/zones/:id",
  requireAuth,
  requireRole("admin", "member"),
  deleteShippingZone,
);

shippingRouter.put(
  "/settings",
  requireAuth,
  requireRole("admin", "member"),
  updateShippingSettings,
);

export default shippingRouter;

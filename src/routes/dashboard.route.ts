import { Router } from "express";
import {
  getDashboardOverview,
  trackFirstPartyVisit,
} from "../controllers/dashboard.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const dashboardRouter = Router();

// Public first-party visit counter
dashboardRouter.post("/track-visit", trackFirstPartyVisit);

// Admin & member dashboard analytics
dashboardRouter.get(
  "/overview",
  requireAuth,
  requireRole("admin", "member"),
  getDashboardOverview,
);

export default dashboardRouter;

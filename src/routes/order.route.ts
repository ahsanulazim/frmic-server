import { Router } from "express";
import {
  createOrder,
  getAllOrders,
  getMyOrders,
  getOrderById,
  updateOrderStatus,
} from "../controllers/order.controller.ts";
import {
  optionalAuth,
  requireAuth,
  requireRole,
} from "../middlewares/auth.middleware.ts";

const orderRouter = Router();

orderRouter.post("/", optionalAuth, createOrder);

orderRouter.get(
  "/my-orders",
  requireAuth,
  requireRole("customer", "member", "admin"),
  getMyOrders,
);

orderRouter.get(
  "/all",
  requireAuth,
  requireRole("admin", "member"),
  getAllOrders,
);

orderRouter.get(
  "/:id",
  requireAuth,
  requireRole("customer", "member", "admin"),
  getOrderById,
);

orderRouter.patch(
  "/:id/status",
  requireAuth,
  requireRole("admin", "member"),
  updateOrderStatus,
);

export default orderRouter;

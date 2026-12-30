import { Router } from "express";
import {
  adminCreateOrder,
  adminUpdateOrder,
  bulkDeleteOrders,
  bulkUpdateOrders,
  createOrder,
  deleteOrder,
  getAllOrders,
  getMyOrders,
  getOrderById,
  trackOrder,
  updateOrderStatus,
} from "../controllers/order.controller.ts";
import {
  optionalAuth,
  requireAuth,
  requireRole,
} from "../middlewares/auth.middleware.ts";
import { sendOrderOtp } from "../controllers/orderOtp.controller.ts";

const orderRouter = Router();

orderRouter.post("/otp/send", sendOrderOtp);
orderRouter.post("/", optionalAuth, createOrder);

orderRouter.post("/track", trackOrder);

orderRouter.post(
  "/admin",
  requireAuth,
  requireRole("admin", "member"),
  adminCreateOrder,
);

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

orderRouter.patch(
  "/bulk/status",
  requireAuth,
  requireRole("admin", "member"),
  bulkUpdateOrders,
);

orderRouter.post(
  "/bulk/delete",
  requireAuth,
  requireRole("admin", "member"),
  bulkDeleteOrders,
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

orderRouter.patch(
  "/:id",
  requireAuth,
  requireRole("admin", "member"),
  adminUpdateOrder,
);

orderRouter.delete(
  "/:id",
  requireAuth,
  requireRole("admin", "member"),
  deleteOrder,
);

export default orderRouter;

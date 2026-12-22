import { Router } from "express";
import {
  bookBulkOrders,
  bookSingleOrder,
  checkCustomerFraud,
  createPickupRequest,
  createReturnRequest,
  getCourierBalance,
  getCourierPaymentById,
  getCourierPayments,
  getCourierStats,
  getParcelsByStatus,
  getParcelStatuses,
  getPoliceStations,
  getReturnRequestById,
  getReturnRequests,
  getWebhookLogs,
  pingCourier,
  syncOrderCourierStatus,
} from "../controllers/courier.controller.ts";
import { requireAuth, requireRole } from "../middlewares/auth.middleware.ts";

const courierRouter = Router();

// Public/cached lookup for checkout & order forms
courierRouter.get("/police-stations", getPoliceStations);

// Admin & member courier operations
courierRouter.use(requireAuth, requireRole("admin", "member"));

courierRouter.get("/ping", pingCourier);
courierRouter.post("/orders/:orderId/book", bookSingleOrder);
courierRouter.post("/orders/bulk-book", bookBulkOrders);
courierRouter.get("/orders/:orderId/sync", syncOrderCourierStatus);

courierRouter.get("/fraud-check/:phone", checkCustomerFraud);
courierRouter.get("/parcel-statuses", getParcelStatuses);
courierRouter.get("/parcel-statuses/:status", getParcelsByStatus);
courierRouter.get("/stats", getCourierStats);

courierRouter.post("/pickup-request", createPickupRequest);
courierRouter.post("/return-request", createReturnRequest);
courierRouter.get("/return-requests", getReturnRequests);
courierRouter.get("/return-requests/:id", getReturnRequestById);

courierRouter.get("/balance", getCourierBalance);
courierRouter.get("/payments", getCourierPayments);
courierRouter.get("/payments/:id", getCourierPaymentById);
courierRouter.get("/webhook-logs", getWebhookLogs);

export default courierRouter;

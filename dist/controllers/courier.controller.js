import mongoose from "mongoose";
import { FINAL_DELIVERY_STATUSES, SteadfastApiError, steadfastService, verifySteadfastWebhookSignature, } from "../lib/steadfast.js";
import { CourierWebhookLog } from "../models/CourierWebhookLog.js";
import { applyOrderStatusUpdate, Order, } from "../models/Order.js";
const mapCourierStatusToOrderStatus = (courierStatus) => {
    switch (courierStatus) {
        case "in_review":
            return "in_progress";
        case "pending":
        case "hold":
        case "delivered_approval_pending":
        case "partial_delivered_approval_pending":
            return "on_the_way";
        case "delivered":
        case "partial_delivered":
            return "delivered";
        case "cancelled":
            return "cancelled";
        default:
            return null;
    }
};
const handleCourierError = (error, res, next) => {
    if (error instanceof SteadfastApiError) {
        const status = error.statusCode >= 400 && error.statusCode < 600
            ? error.statusCode
            : 502;
        res.status(status).json({
            message: error.message,
            details: error.details,
        });
        return;
    }
    next(error);
};
const buildSteadfastPayloadFromOrder = (order, overrides) => {
    const fullAddress = [
        order.shippingAddress?.address,
        order.shippingAddress?.thana,
        order.shippingAddress?.district,
    ]
        .filter(Boolean)
        .join(", ");
    const itemSummary = order.items
        .map((item) => `${item.title} x${item.quantity}`)
        .join(", ");
    const defaultCod = order.paymentStatus === "paid" ? 0 : order.total;
    return {
        invoice: order.orderNumber,
        recipient_name: order.customer?.fullName || "",
        recipient_phone: order.customer?.phone || "",
        recipient_address: fullAddress,
        cod_amount: overrides?.codAmount !== undefined ? overrides.codAmount : defaultCod,
        note: overrides?.note,
        alternative_phone: overrides?.alternativePhone,
        recipient_email: order.customer?.email || undefined,
        item_description: itemSummary,
        total_lot: order.totalItems,
        delivery_type: overrides?.deliveryType,
    };
};
export const pingCourier = async (_req, res, next) => {
    try {
        const data = await steadfastService.ping();
        res.json({ ok: true, data });
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const bookSingleOrder = async (req, res, next) => {
    try {
        const { orderId } = req.params;
        if (typeof orderId !== "string" || !mongoose.Types.ObjectId.isValid(orderId)) {
            res.status(400).json({ message: "Invalid order ID." });
            return;
        }
        const order = await Order.findById(orderId);
        if (!order) {
            res.status(404).json({ message: "Order not found." });
            return;
        }
        if (order.courier?.consignmentId) {
            res.status(409).json({
                message: "Order is already booked with Steadfast.",
                courier: order.courier,
            });
            return;
        }
        const { codAmount, note, deliveryType, alternativePhone } = req.body || {};
        const payload = buildSteadfastPayloadFromOrder(order, {
            codAmount: typeof codAmount === "number" ? codAmount : undefined,
            note: typeof note === "string" ? note : undefined,
            deliveryType: deliveryType === 0 || deliveryType === 1 ? deliveryType : undefined,
            alternativePhone: typeof alternativePhone === "string" ? alternativePhone : undefined,
        });
        const result = await steadfastService.createOrder(payload);
        const consignment = result.consignment;
        const now = new Date();
        order.set("courier", {
            provider: "steadfast",
            consignmentId: consignment.consignment_id,
            trackingCode: consignment.tracking_code,
            invoice: consignment.invoice,
            status: consignment.status,
            codAmount: consignment.cod_amount,
            deliveryCharge: 0,
            trackingMessage: result.message || "Consignment booked with Steadfast.",
            bookedAt: now,
            lastSyncedAt: now,
            trackingHistory: [
                {
                    status: consignment.status,
                    message: result.message || "Consignment booked with Steadfast.",
                    updatedAt: now,
                },
            ],
        });
        const mappedStatus = mapCourierStatusToOrderStatus(consignment.status) || "in_progress";
        if (order.orderStatus === "order_placed" ||
            order.orderStatus === "accepted" ||
            order.orderStatus === "in_progress") {
            applyOrderStatusUpdate(order, mappedStatus, now);
        }
        await order.save();
        res.status(201).json({
            message: result.message || "Order booked with Steadfast.",
            order,
            consignment,
        });
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const bookBulkOrders = async (req, res, next) => {
    try {
        const { orderIds, note, deliveryType } = req.body || {};
        if (!Array.isArray(orderIds) || orderIds.length === 0) {
            res.status(400).json({ message: "orderIds array is required." });
            return;
        }
        if (orderIds.length > 500) {
            res
                .status(400)
                .json({ message: "Maximum 500 orders can be booked at once." });
            return;
        }
        const validIds = orderIds.filter((id) => typeof id === "string" && mongoose.Types.ObjectId.isValid(id));
        if (validIds.length !== orderIds.length) {
            res.status(400).json({ message: "One or more invalid order IDs." });
            return;
        }
        const orders = await Order.find({ _id: { $in: validIds } });
        const unbookedOrders = orders.filter((o) => !o.courier?.consignmentId);
        if (unbookedOrders.length === 0) {
            res.status(409).json({
                message: "All selected orders are already booked with Steadfast.",
            });
            return;
        }
        const payloadItems = unbookedOrders.map((order) => buildSteadfastPayloadFromOrder(order, {
            note: typeof note === "string" ? note : undefined,
            deliveryType: deliveryType === 0 || deliveryType === 1 ? deliveryType : undefined,
        }));
        const results = await steadfastService.createBulkOrdersExtended(payloadItems);
        const resultByInvoice = new Map((Array.isArray(results) ? results : []).map((r) => [r.invoice, r]));
        const now = new Date();
        const succeeded = [];
        const failed = [];
        for (const order of unbookedOrders) {
            const itemResult = resultByInvoice.get(order.orderNumber);
            if (itemResult && itemResult.consignment_id) {
                order.set("courier", {
                    provider: "steadfast",
                    consignmentId: itemResult.consignment_id,
                    trackingCode: itemResult.tracking_code || "",
                    invoice: order.orderNumber,
                    status: itemResult.status || "in_review",
                    codAmount: Number(itemResult.cod_amount) || 0,
                    deliveryCharge: 0,
                    trackingMessage: "Consignment booked via bulk upload.",
                    bookedAt: now,
                    lastSyncedAt: now,
                    trackingHistory: [
                        {
                            status: itemResult.status || "in_review",
                            message: "Consignment booked via bulk upload.",
                            updatedAt: now,
                        },
                    ],
                });
                const mappedStatus = mapCourierStatusToOrderStatus(itemResult.status) || "in_progress";
                if (order.orderStatus === "order_placed" ||
                    order.orderStatus === "accepted" ||
                    order.orderStatus === "in_progress") {
                    applyOrderStatusUpdate(order, mappedStatus, now);
                }
                await order.save();
                succeeded.push(order.orderNumber);
            }
            else {
                failed.push({
                    orderNumber: order.orderNumber,
                    error: itemResult?.errors || itemResult?.status || "Booking failed",
                });
            }
        }
        res.json({
            message: `Booked ${succeeded.length} order(s), ${failed.length} failed.`,
            succeeded,
            failed,
            rawResults: results,
        });
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const syncOrderCourierStatus = async (req, res, next) => {
    try {
        const { orderId } = req.params;
        if (typeof orderId !== "string" || !mongoose.Types.ObjectId.isValid(orderId)) {
            res.status(400).json({ message: "Invalid order ID." });
            return;
        }
        const order = await Order.findById(orderId);
        if (!order) {
            res.status(404).json({ message: "Order not found." });
            return;
        }
        if (!order.courier?.consignmentId) {
            res.status(400).json({
                message: "This order has not been booked with Steadfast yet.",
            });
            return;
        }
        const [statusData, trackingsData] = await Promise.all([
            steadfastService.getStatusByCidWithReturnStatus(order.courier.consignmentId),
            steadfastService.getTrackingsByInvoice(order.orderNumber).catch(() => null),
        ]);
        const now = new Date();
        const prevStatus = order.courier.status;
        order.courier.status = statusData.delivery_status;
        if (statusData.return_status) {
            order.courier.returnStatus = statusData.return_status;
        }
        order.courier.lastSyncedAt = now;
        if (prevStatus !== statusData.delivery_status) {
            order.courier.trackingHistory.push({
                status: statusData.delivery_status,
                message: `Synced status: ${statusData.delivery_status}`,
                updatedAt: now,
            });
        }
        const mappedStatus = mapCourierStatusToOrderStatus(statusData.delivery_status);
        if (mappedStatus && mappedStatus !== order.orderStatus) {
            applyOrderStatusUpdate(order, mappedStatus, now);
        }
        if (FINAL_DELIVERY_STATUSES.has(statusData.delivery_status) &&
            statusData.delivery_status === "delivered" &&
            order.paymentMethod === "cash_on_delivery") {
            order.paymentStatus = "paid";
        }
        await order.save();
        res.json({
            message: "Courier status synced.",
            courier: order.courier,
            orderStatus: order.orderStatus,
            paymentStatus: order.paymentStatus,
            trackings: trackingsData,
        });
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const checkCustomerFraud = async (req, res, next) => {
    try {
        const phone = String(req.params.phone || "").trim();
        if (!phone) {
            res.status(400).json({ message: "Phone number is required." });
            return;
        }
        const data = await steadfastService.fraudCheck(phone);
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getParcelStatuses = async (_req, res, next) => {
    try {
        const data = await steadfastService.getParcelStatuses();
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getParcelsByStatus = async (req, res, next) => {
    try {
        const status = String(req.params.status || "").trim();
        const page = req.query.page ? Number(req.query.page) : undefined;
        const data = await steadfastService.getParcelsByStatus(status, page);
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getCourierStats = async (req, res, next) => {
    try {
        const start_date = typeof req.query.start_date === "string"
            ? req.query.start_date
            : undefined;
        const end_date = typeof req.query.end_date === "string" ? req.query.end_date : undefined;
        const data = await steadfastService.getStats({ start_date, end_date });
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const createPickupRequest = async (req, res, next) => {
    try {
        const data = await steadfastService.createPickupRequest(req.body || {});
        res.status(201).json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const createReturnRequest = async (req, res, next) => {
    try {
        const data = await steadfastService.createReturnRequest(req.body || {});
        res.status(201).json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getReturnRequests = async (req, res, next) => {
    try {
        const page = req.query.page ? Number(req.query.page) : undefined;
        const data = await steadfastService.getReturnRequests(page);
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getReturnRequestById = async (req, res, next) => {
    try {
        const data = await steadfastService.getReturnRequestById(String(req.params.id));
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getCourierBalance = async (_req, res, next) => {
    try {
        const data = await steadfastService.getBalance();
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getCourierPayments = async (req, res, next) => {
    try {
        const page = req.query.page ? Number(req.query.page) : undefined;
        const data = await steadfastService.getPayments(page);
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getCourierPaymentById = async (req, res, next) => {
    try {
        const data = await steadfastService.getPaymentById(String(req.params.id));
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getPoliceStations = async (_req, res, next) => {
    try {
        const data = await steadfastService.getPoliceStations();
        res.json(data);
    }
    catch (error) {
        handleCourierError(error, res, next);
    }
};
export const getWebhookLogs = async (req, res, next) => {
    try {
        const limit = Math.min(Number(req.query.limit) || 30, 100);
        const logs = await CourierWebhookLog.find()
            .sort({ createdAt: -1 })
            .limit(limit)
            .lean();
        res.json({ logs });
    }
    catch (error) {
        next(error);
    }
};
export const handleSteadfastWebhook = async (req, res) => {
    try {
        const rawBody = Buffer.isBuffer(req.body)
            ? req.body
            : Buffer.from(JSON.stringify(req.body || {}), "utf8");
        const signature = req.get("X-Signature");
        const authHeader = req.get("Authorization");
        if (!verifySteadfastWebhookSignature(rawBody, signature, authHeader)) {
            res.status(401).json({ message: "Invalid webhook signature" });
            return;
        }
        const event = JSON.parse(rawBody.toString("utf8"));
        const idempotencyKey = req.get("Idempotency-Key");
        if (idempotencyKey) {
            const existing = await CourierWebhookLog.findOne({ idempotencyKey })
                .select("_id")
                .lean();
            if (existing) {
                res.status(200).json({ status: "duplicate_ignored" });
                return;
            }
        }
        const logKey = idempotencyKey ||
            `${event.notification_type || "unknown"}:${event.consignment_id || ""}:${event.updated_at || Date.now()}`;
        await CourierWebhookLog.create({
            idempotencyKey: logKey,
            notificationType: event.notification_type || "unknown",
            consignmentId: typeof event.consignment_id === "number"
                ? event.consignment_id
                : undefined,
            invoice: typeof event.invoice === "string" ? event.invoice : undefined,
            payload: event,
        }).catch((err) => {
            if (err?.code !== 11000)
                throw err;
        });
        if (event.notification_type === "delivery_status" ||
            event.notification_type === "tracking_update" ||
            event.notification_type === "consignment_update") {
            const query = [];
            if (typeof event.consignment_id === "number") {
                query.push({ "courier.consignmentId": event.consignment_id });
            }
            if (typeof event.invoice === "string" && event.invoice) {
                query.push({ orderNumber: event.invoice });
            }
            if (query.length > 0) {
                const order = await Order.findOne({ $or: query });
                if (order) {
                    const eventTime = event.updated_at
                        ? new Date(event.updated_at)
                        : new Date();
                    const currentStatus = event.status || order.courier?.status || "unknown";
                    const historyEntry = {
                        status: currentStatus,
                        message: event.tracking_message ||
                            `Webhook event: ${event.notification_type}`,
                        updatedAt: Number.isNaN(eventTime.getTime())
                            ? new Date()
                            : eventTime,
                    };
                    if (!order.courier) {
                        order.set("courier", {
                            provider: "steadfast",
                            consignmentId: event.consignment_id,
                            invoice: event.invoice || order.orderNumber,
                            status: currentStatus,
                            deliveryCharge: event.delivery_charge || 0,
                            codAmount: event.cod_amount ?? order.total,
                            trackingMessage: event.tracking_message || "",
                            lastSyncedAt: new Date(),
                            trackingHistory: [historyEntry],
                        });
                    }
                    else {
                        if (event.status)
                            order.courier.status = event.status;
                        if (typeof event.delivery_charge === "number") {
                            order.courier.deliveryCharge = event.delivery_charge;
                        }
                        if (typeof event.cod_amount === "number") {
                            order.courier.codAmount = event.cod_amount;
                        }
                        if (event.tracking_message) {
                            order.courier.trackingMessage = event.tracking_message;
                        }
                        order.courier.lastSyncedAt = new Date();
                        order.courier.trackingHistory.push(historyEntry);
                    }
                    if (event.status) {
                        const eventDate = Number.isNaN(eventTime.getTime())
                            ? new Date()
                            : eventTime;
                        const mappedStatus = mapCourierStatusToOrderStatus(event.status);
                        if (mappedStatus && mappedStatus !== order.orderStatus) {
                            applyOrderStatusUpdate(order, mappedStatus, eventDate);
                        }
                        if (event.notification_type === "delivery_status" &&
                            FINAL_DELIVERY_STATUSES.has(event.status) &&
                            event.status === "delivered" &&
                            order.paymentMethod === "cash_on_delivery") {
                            order.paymentStatus = "paid";
                        }
                    }
                    await order.save();
                }
            }
        }
        res.status(200).json({ status: "success" });
    }
    catch (error) {
        console.error("Steadfast webhook error:", error);
        res.status(500).json({ message: "Webhook processing failed" });
    }
};

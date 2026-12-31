import crypto from "node:crypto";
import type { NextFunction, Response } from "express";
import mongoose from "mongoose";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.ts";
import {
  Order,
  ORDER_STATUS_VALUES,
  STATUS_TIMESTAMP_FIELD,
  type OrderStatusValue,
} from "../models/Order.ts";
import { Product } from "../models/Product.ts";
import {
  calculateOrderShippingFee,
  type ShippingCalculableItem,
} from "../lib/shipping.ts";
import {
  extractRequestMetaContext,
  sendMetaCapiEvent,
} from "../lib/metaCapi.ts";
import { SmsServiceError } from "../lib/sms.ts";
import { emitDashboardInvalidate } from "../socket/index.ts";
import {
  consumeOrderOtp,
  OtpValidationError,
  verifyOrderOtpOrThrow,
} from "./orderOtp.controller.ts";

interface IncomingOrderItem {
  productId: string;
  variantId?: string;
  quantity: number;
}

interface IncomingAddress {
  country?: string;
  address?: string;
  district?: string;
  thana?: string;
}

const ORDER_ID_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

const generateOrderNumber = () => {
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ORDER_ID_CHARS[bytes[i] % ORDER_ID_CHARS.length];
  }
  return `FRM-${code}`;
};

const generateUniqueOrderNumber = async (): Promise<string> => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateOrderNumber();
    const exists = await Order.exists({ orderNumber: candidate });
    if (!exists) return candidate;
  }
  return `FRM-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
};

const makeItemKey = (productId: string, variantId?: string) =>
  `${productId}:${variantId || ""}`;

interface ResolvedOrderItemsResult {
  verifiedItems: Array<{
    productId: mongoose.Types.ObjectId;
    variantId?: string;
    title: string;
    sku: string;
    image: string;
    variantOptions?: Record<string, string>;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  shippingItems: ShippingCalculableItem[];
  subtotal: number;
  totalItems: number;
}

class OrderValidationError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

const resolveVerifiedOrderItems = async (
  items: IncomingOrderItem[],
  options?: {
    existingItemsMap?: Map<string, { unitPrice: number }>;
    allowNonPublished?: boolean;
  },
): Promise<ResolvedOrderItemsResult> => {
  const productIds = items.map((item) => item.productId);
  const validIds = productIds.filter((id) =>
    mongoose.Types.ObjectId.isValid(id),
  );
  if (validIds.length !== productIds.length) {
    throw new OrderValidationError(400, "Invalid product ID in order items.");
  }

  const productQuery: Record<string, unknown> = { _id: { $in: validIds } };
  if (!options?.allowNonPublished) {
    productQuery.status = "published";
  }

  const products = await Product.find(productQuery).lean();
  const productMap = new Map(products.map((p) => [String(p._id), p]));

  let subtotal = 0;
  let totalItems = 0;
  const verifiedItems: ResolvedOrderItemsResult["verifiedItems"] = [];
  const shippingItems: ShippingCalculableItem[] = [];

  for (const item of items) {
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new OrderValidationError(400, "Invalid item quantity.");
    }

    const product = productMap.get(item.productId);
    if (!product) {
      throw new OrderValidationError(
        404,
        "One or more products in the order are no longer available.",
      );
    }

    let unitPrice =
      typeof product.salePrice === "number" && product.salePrice >= 0
        ? product.salePrice
        : product.regularPrice;
    let sku = product.sku || "";
    let image =
      product.images?.find((img) => img.isPrimary)?.url ||
      product.images?.[0]?.url ||
      "";
    let variantOptions: Record<string, string> | undefined;

    if (item.variantId && Array.isArray(product.variants)) {
      const variant = product.variants.find(
        (v) => String(v._id) === item.variantId && v.isActive !== false,
      );
      if (!variant) {
        throw new OrderValidationError(
          404,
          `Selected variant for "${product.title}" is unavailable.`,
        );
      }
      if (
        product.trackQuantity !== false &&
        typeof variant.stock === "number" &&
        variant.stock < quantity
      ) {
        throw new OrderValidationError(
          400,
          `Insufficient stock for "${product.title}". Available: ${variant.stock}.`,
        );
      }
      unitPrice =
        typeof variant.salePrice === "number" && variant.salePrice >= 0
          ? variant.salePrice
          : variant.regularPrice;
      sku = variant.sku || sku;
      image = variant.image || image;
      if (variant.options) {
        variantOptions =
          variant.options instanceof Map
            ? Object.fromEntries(variant.options)
            : (variant.options as Record<string, string>);
      }
    } else if (
      product.trackQuantity !== false &&
      typeof product.stock === "number" &&
      product.stock < quantity
    ) {
      throw new OrderValidationError(
        400,
        `Insufficient stock for "${product.title}". Available: ${product.stock}.`,
      );
    }

    // Preserve unitPrice for items already present on the order during admin edit
    const existingItem = options?.existingItemsMap?.get(
      makeItemKey(item.productId, item.variantId),
    );
    if (existingItem && typeof existingItem.unitPrice === "number") {
      unitPrice = existingItem.unitPrice;
    }

    const lineTotal = unitPrice * quantity;
    subtotal += lineTotal;
    totalItems += quantity;

    verifiedItems.push({
      productId: product._id,
      variantId: item.variantId || undefined,
      title: product.title,
      sku,
      image,
      variantOptions,
      quantity,
      unitPrice,
      lineTotal,
    });

    shippingItems.push({
      quantity,
      freeShipping: Boolean(product.freeShipping),
      weightGrams:
        typeof product.weightGrams === "number" ? product.weightGrams : 0,
    });
  }

  return { verifiedItems, shippingItems, subtotal, totalItems };
};

export const createOrder = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const {
      customer,
      shippingAddress,
      billingAddress,
      deliveryAddressType = "same",
      items,
      paymentMethod = "cash_on_delivery",
      otp,
      metaTracking,
      trafficSource,
      utmCampaign,
    } = req.body as {
      customer?: {
        fullName?: string;
        companyName?: string;
        email?: string;
        phone?: string;
      };
      shippingAddress?: IncomingAddress;
      billingAddress?: IncomingAddress;
      deliveryAddressType?: "same" | "different";
      items?: IncomingOrderItem[];
      paymentMethod?: string;
      otp?: string;
      trafficSource?: string;
      utmCampaign?: string;
      metaTracking?: {
        eventId?: string;
        fbp?: string;
        fbc?: string;
        eventSourceUrl?: string;
      };
    };

    if (!customer?.fullName?.trim() || !customer?.phone?.trim()) {
      res.status(400).json({
        message: "Full name and phone are required.",
      });
      return;
    }

    if (
      !shippingAddress?.address?.trim() ||
      !shippingAddress?.district?.trim()
    ) {
      res.status(400).json({
        message: "Shipping address and district are required.",
      });
      return;
    }

    if (
      deliveryAddressType === "different" &&
      (!billingAddress?.address?.trim() || !billingAddress?.district?.trim())
    ) {
      res.status(400).json({
        message: "Billing address and district are required.",
      });
      return;
    }

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ message: "Order must contain at least one item." });
      return;
    }

    if (paymentMethod !== "cash_on_delivery") {
      res.status(400).json({
        message: "Only Cash on Delivery is supported at this time.",
      });
      return;
    }

    try {
      const normalizedOtpPhone = await verifyOrderOtpOrThrow(
        customer.phone,
        otp,
      );

      const { verifiedItems, shippingItems, subtotal, totalItems } =
        await resolveVerifiedOrderItems(items);

      const { shippingFee } = await calculateOrderShippingFee({
        district: shippingAddress.district.trim(),
        items: shippingItems,
      });
      const taxes = 0;
      const couponDiscount = 0;
      const total = Math.max(
        0,
        subtotal + shippingFee + taxes - couponDiscount,
      );

      const normalizedShipping = {
        country: shippingAddress.country?.trim() || "Bangladesh",
        address: shippingAddress.address.trim(),
        district: shippingAddress.district.trim(),
        thana: shippingAddress.thana?.trim() || "",
      };

      const normalizedBilling =
        deliveryAddressType === "different" && billingAddress?.address
          ? {
              country:
                billingAddress.country?.trim() || normalizedShipping.country,
              address: billingAddress.address.trim(),
              district: billingAddress.district!.trim(),
              thana: billingAddress.thana?.trim() || "",
            }
          : normalizedShipping;

      const orderNumber = await generateUniqueOrderNumber();

      const allowedSources = ["facebook", "google", "youtube", "organic"] as const;
      type TrafficSource = (typeof allowedSources)[number];
      const rawTrafficSource = String(trafficSource || "").toLowerCase();
      const normalizedTrafficSource: TrafficSource = (
        allowedSources as readonly string[]
      ).includes(rawTrafficSource)
        ? (rawTrafficSource as TrafficSource)
        : "organic";

      const order = await Order.create({
        orderNumber,
        userId: req.dbUser?._id || undefined,
        trafficSource: normalizedTrafficSource,
        utmCampaign: typeof utmCampaign === "string" ? utmCampaign.trim() : "",
        customer: {
          fullName: customer.fullName.trim(),
          companyName: customer.companyName?.trim() || "",
          email: customer.email?.trim().toLowerCase() || "",
          phone: customer.phone.trim(),
        },
        shippingAddress: normalizedShipping,
        billingAddress: normalizedBilling,
        deliveryAddressType,
        items: verifiedItems,
        paymentMethod: "cash_on_delivery",
        paymentStatus: "unpaid",
        orderStatus: "order_placed",
        statusTimestamps: { orderPlacedAt: new Date() },
        totalItems,
        subtotal,
        shippingFee,
        taxes,
        couponDiscount,
        total,
      });

      await consumeOrderOtp(normalizedOtpPhone);

      const metaContext = extractRequestMetaContext(req, metaTracking);
      const purchaseEventId =
        metaContext.eventId || `purchase_${order.orderNumber}`;

      void sendMetaCapiEvent({
        eventName: "Purchase",
        eventId: purchaseEventId,
        eventSourceUrl: metaContext.eventSourceUrl,
        actionSource: "website",
        userData: {
          fullName: order.customer?.fullName || customer.fullName.trim(),
          email:
            order.customer?.email ||
            customer.email?.trim().toLowerCase() ||
            undefined,
          phone: order.customer?.phone || customer.phone.trim(),
          city: normalizedShipping.district,
          state: normalizedShipping.thana || undefined,
          country: normalizedShipping.country,
          externalId: req.dbUser?._id ? String(req.dbUser._id) : undefined,
          fbp: metaContext.fbp,
          fbc: metaContext.fbc,
          clientIpAddress: metaContext.clientIpAddress,
          clientUserAgent: metaContext.clientUserAgent,
        },
        customData: {
          currency: "BDT",
          value: order.total,
          content_type: "product",
          order_id: order.orderNumber,
          num_items: order.totalItems,
          content_ids: order.items.map((item) => String(item.productId)),
          contents: order.items.map((item) => ({
            id: String(item.productId),
            quantity: item.quantity,
            item_price: item.unitPrice,
          })),
        },
      });

      emitDashboardInvalidate("order");

      res.status(201).json({
        message: "Order placed successfully.",
        order,
        metaEventId: purchaseEventId,
      });
    } catch (err) {
      if (
        err instanceof OrderValidationError ||
        err instanceof OtpValidationError ||
        err instanceof SmsServiceError
      ) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
};

export const getMyOrders = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const userId = req.dbUser?._id;
    if (!userId) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }

    const orders = await Order.find({ userId })
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json({ orders });
  } catch (error) {
    next(error);
  }
};

const VALID_ORDER_STATUSES = ORDER_STATUS_VALUES;

const VALID_PAYMENT_STATUSES = ["unpaid", "paid", "refunded"] as const;

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const getAllOrders = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const status =
      typeof req.query.status === "string" ? req.query.status.trim() : "";
    const paymentStatus =
      typeof req.query.paymentStatus === "string"
        ? req.query.paymentStatus.trim()
        : "";
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";

    const filter: Record<string, unknown> = {};
    if (status) {
      filter.orderStatus = status;
    }
    if (paymentStatus) {
      filter.paymentStatus = paymentStatus;
    }
    if (search) {
      const regex = new RegExp(escapeRegex(search), "i");
      filter.$or = [
        { orderNumber: regex },
        { "customer.fullName": regex },
        { "customer.email": regex },
        { "customer.phone": regex },
        { "shippingAddress.district": regex },
      ];
    }

    const [orders, totalCount] = await Promise.all([
      Order.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Order.countDocuments(filter),
    ]);

    const totalPages = Math.max(1, Math.ceil(totalCount / limit));
    const from = totalCount === 0 ? 0 : (page - 1) * limit + 1;
    const to = Math.min(page * limit, totalCount);

    res.status(200).json({
      orders,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages,
        from,
        to,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getOrderById = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ message: "Invalid order ID" });
      return;
    }

    const order = await Order.findById(id).lean();
    if (!order) {
      res.status(404).json({ message: "Order not found" });
      return;
    }

    const isStaff =
      req.dbUser?.role === "admin" || req.dbUser?.role === "member";
    const isOwner =
      order.userId && String(order.userId) === String(req.dbUser?._id);

    if (!isStaff && !isOwner) {
      res.status(403).json({ message: "Forbidden" });
      return;
    }

    res.status(200).json({ order });
  } catch (error) {
    next(error);
  }
};

export const updateOrderStatus = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ message: "Invalid order ID" });
      return;
    }

    const { orderStatus, paymentStatus } = req.body as {
      orderStatus?: string;
      paymentStatus?: string;
    };

    const update: Record<string, unknown> = {};
    if (orderStatus) {
      if (
        !VALID_ORDER_STATUSES.includes(orderStatus as OrderStatusValue)
      ) {
        res.status(400).json({ message: "Invalid order status." });
        return;
      }
      const typedStatus = orderStatus as OrderStatusValue;
      update.orderStatus = typedStatus;
      update[`statusTimestamps.${STATUS_TIMESTAMP_FIELD[typedStatus]}`] =
        new Date();
    }
    if (paymentStatus) {
      if (
        !VALID_PAYMENT_STATUSES.includes(
          paymentStatus as (typeof VALID_PAYMENT_STATUSES)[number],
        )
      ) {
        res.status(400).json({ message: "Invalid payment status." });
        return;
      }
      update.paymentStatus = paymentStatus;
    }

    if (Object.keys(update).length === 0) {
      res.status(400).json({ message: "No status fields provided to update." });
      return;
    }

    const order = await Order.findByIdAndUpdate(
      id,
      { $set: update },
      { returnDocument: "after", runValidators: true },
    ).lean();

    if (!order) {
      res.status(404).json({ message: "Order not found" });
      return;
    }

    emitDashboardInvalidate("order");

    res.status(200).json({ message: "Order updated", order });
  } catch (error) {
    next(error);
  }
};

export const deleteOrder = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ message: "Invalid order ID" });
      return;
    }

    const deleted = await Order.findByIdAndDelete(id).lean();
    if (!deleted) {
      res.status(404).json({ message: "Order not found" });
      return;
    }

    res.status(200).json({ message: "Order deleted successfully" });
  } catch (error) {
    next(error);
  }
};

export const bulkUpdateOrders = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { ids, orderStatus, paymentStatus } = req.body as {
      ids?: unknown;
      orderStatus?: string;
      paymentStatus?: string;
    };

    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ message: "Order IDs are required." });
      return;
    }

    const validIds = ids.filter(
      (id): id is string =>
        typeof id === "string" && mongoose.Types.ObjectId.isValid(id),
    );
    if (validIds.length !== ids.length) {
      res.status(400).json({ message: "One or more order IDs are invalid." });
      return;
    }

    const update: Record<string, unknown> = {};
    if (orderStatus) {
      if (
        !VALID_ORDER_STATUSES.includes(
          orderStatus as (typeof VALID_ORDER_STATUSES)[number],
        )
      ) {
        res.status(400).json({ message: "Invalid order status." });
        return;
      }
      const typedStatus = orderStatus as OrderStatusValue;
      update.orderStatus = typedStatus;
      update[`statusTimestamps.${STATUS_TIMESTAMP_FIELD[typedStatus]}`] =
        new Date();
    }
    if (paymentStatus) {
      if (
        !VALID_PAYMENT_STATUSES.includes(
          paymentStatus as (typeof VALID_PAYMENT_STATUSES)[number],
        )
      ) {
        res.status(400).json({ message: "Invalid payment status." });
        return;
      }
      update.paymentStatus = paymentStatus;
    }

    if (Object.keys(update).length === 0) {
      res.status(400).json({ message: "No status fields provided to update." });
      return;
    }

    const result = await Order.updateMany(
      { _id: { $in: validIds } },
      { $set: update },
      { runValidators: true },
    );

    res.status(200).json({
      message: `${result.modifiedCount} order(s) updated successfully`,
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    next(error);
  }
};

export const bulkDeleteOrders = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { ids } = req.body as { ids?: unknown };

    if (!Array.isArray(ids) || ids.length === 0) {
      res.status(400).json({ message: "Order IDs are required." });
      return;
    }

    const validIds = ids.filter(
      (id): id is string =>
        typeof id === "string" && mongoose.Types.ObjectId.isValid(id),
    );
    if (validIds.length !== ids.length) {
      res.status(400).json({ message: "One or more order IDs are invalid." });
      return;
    }

    const result = await Order.deleteMany({ _id: { $in: validIds } });

    res.status(200).json({
      message: `${result.deletedCount} order(s) deleted successfully`,
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    next(error);
  }
};

interface AdminOrderBody {
  userId?: string;
  customer?: {
    fullName?: string;
    companyName?: string;
    email?: string;
    phone?: string;
  };
  shippingAddress?: IncomingAddress;
  billingAddress?: IncomingAddress;
  deliveryAddressType?: "same" | "different";
  items?: IncomingOrderItem[];
  orderStatus?: string;
  paymentStatus?: string;
  shippingFee?: number;
  couponDiscount?: number;
}

export const adminCreateOrder = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const {
      userId,
      customer,
      shippingAddress,
      billingAddress,
      deliveryAddressType = "same",
      items,
      orderStatus = "order_placed",
      paymentStatus = "unpaid",
      shippingFee = 0,
      couponDiscount = 0,
    } = req.body as AdminOrderBody;

    if (!customer?.fullName?.trim() || !customer?.phone?.trim()) {
      res.status(400).json({
        message: "Customer full name and phone are required.",
      });
      return;
    }

    if (
      !shippingAddress?.address?.trim() ||
      !shippingAddress?.district?.trim()
    ) {
      res.status(400).json({
        message: "Shipping address and district are required.",
      });
      return;
    }

    if (
      deliveryAddressType === "different" &&
      (!billingAddress?.address?.trim() || !billingAddress?.district?.trim())
    ) {
      res.status(400).json({
        message: "Billing address and district are required.",
      });
      return;
    }

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ message: "Order must contain at least one item." });
      return;
    }

    if (
      !VALID_ORDER_STATUSES.includes(
        orderStatus as (typeof VALID_ORDER_STATUSES)[number],
      )
    ) {
      res.status(400).json({ message: "Invalid order status." });
      return;
    }

    if (
      !VALID_PAYMENT_STATUSES.includes(
        paymentStatus as (typeof VALID_PAYMENT_STATUSES)[number],
      )
    ) {
      res.status(400).json({ message: "Invalid payment status." });
      return;
    }

    const parsedShippingFee = Math.max(0, Number(shippingFee) || 0);
    const parsedDiscount = Math.max(0, Number(couponDiscount) || 0);
    const validUserId =
      userId && mongoose.Types.ObjectId.isValid(userId) ? userId : undefined;

    try {
      const { verifiedItems, subtotal, totalItems } =
        await resolveVerifiedOrderItems(items);

      const taxes = 0;
      const total = Math.max(
        0,
        subtotal + parsedShippingFee + taxes - parsedDiscount,
      );

      const normalizedShipping = {
        country: shippingAddress.country?.trim() || "Bangladesh",
        address: shippingAddress.address.trim(),
        district: shippingAddress.district.trim(),
        thana: shippingAddress.thana?.trim() || "",
      };

      const normalizedBilling =
        deliveryAddressType === "different" && billingAddress?.address
          ? {
              country:
                billingAddress.country?.trim() || normalizedShipping.country,
              address: billingAddress.address.trim(),
              district: billingAddress.district!.trim(),
              thana: billingAddress.thana?.trim() || "",
            }
          : normalizedShipping;

      const now = new Date();
      const typedOrderStatus = orderStatus as OrderStatusValue;
      const statusTimestamps: Record<string, Date> = { orderPlacedAt: now };
      if (typedOrderStatus !== "order_placed") {
        statusTimestamps[STATUS_TIMESTAMP_FIELD[typedOrderStatus]] = now;
      }

      const orderNumber = await generateUniqueOrderNumber();

      const order = await Order.create({
        orderNumber,
        userId: validUserId,
        customer: {
          fullName: customer.fullName.trim(),
          companyName: customer.companyName?.trim() || "",
          email: customer.email?.trim().toLowerCase() || "",
          phone: customer.phone.trim(),
        },
        shippingAddress: normalizedShipping,
        billingAddress: normalizedBilling,
        deliveryAddressType,
        items: verifiedItems,
        paymentMethod: "cash_on_delivery",
        paymentStatus: paymentStatus as (typeof VALID_PAYMENT_STATUSES)[number],
        orderStatus: typedOrderStatus,
        statusTimestamps,
        totalItems,
        subtotal,
        shippingFee: parsedShippingFee,
        taxes,
        couponDiscount: parsedDiscount,
        total,
      });

      res.status(201).json({
        message: "Order created successfully.",
        order,
      });
    } catch (err) {
      if (
        err instanceof OrderValidationError ||
        err instanceof OtpValidationError ||
        err instanceof SmsServiceError
      ) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
};

export const adminUpdateOrder = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const id = String(req.params.id || "");
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ message: "Invalid order ID" });
      return;
    }

    const existingOrder = await Order.findById(id).lean();
    if (!existingOrder) {
      res.status(404).json({ message: "Order not found" });
      return;
    }

    const {
      userId,
      customer,
      shippingAddress,
      billingAddress,
      deliveryAddressType = existingOrder.deliveryAddressType,
      items,
      orderStatus = existingOrder.orderStatus,
      paymentStatus = existingOrder.paymentStatus,
      shippingFee = existingOrder.shippingFee,
      couponDiscount = existingOrder.couponDiscount,
    } = req.body as AdminOrderBody;

    if (!customer?.fullName?.trim() || !customer?.phone?.trim()) {
      res.status(400).json({
        message: "Customer full name and phone are required.",
      });
      return;
    }

    if (
      !shippingAddress?.address?.trim() ||
      !shippingAddress?.district?.trim()
    ) {
      res.status(400).json({
        message: "Shipping address and district are required.",
      });
      return;
    }

    if (
      deliveryAddressType === "different" &&
      (!billingAddress?.address?.trim() || !billingAddress?.district?.trim())
    ) {
      res.status(400).json({
        message: "Billing address and district are required.",
      });
      return;
    }

    if (!Array.isArray(items) || items.length === 0) {
      res.status(400).json({ message: "Order must contain at least one item." });
      return;
    }

    if (
      !VALID_ORDER_STATUSES.includes(
        orderStatus as (typeof VALID_ORDER_STATUSES)[number],
      )
    ) {
      res.status(400).json({ message: "Invalid order status." });
      return;
    }

    if (
      !VALID_PAYMENT_STATUSES.includes(
        paymentStatus as (typeof VALID_PAYMENT_STATUSES)[number],
      )
    ) {
      res.status(400).json({ message: "Invalid payment status." });
      return;
    }

    const existingItemsMap = new Map<string, { unitPrice: number }>();
    for (const existingItem of existingOrder.items) {
      existingItemsMap.set(
        makeItemKey(
          String(existingItem.productId),
          existingItem.variantId ?? undefined,
        ),
        { unitPrice: existingItem.unitPrice },
      );
    }

    const parsedShippingFee = Math.max(0, Number(shippingFee) || 0);
    const parsedDiscount = Math.max(0, Number(couponDiscount) || 0);
    const validUserId =
      userId === ""
        ? undefined
        : userId && mongoose.Types.ObjectId.isValid(userId)
          ? userId
          : existingOrder.userId;

    try {
      const { verifiedItems, subtotal, totalItems } =
        await resolveVerifiedOrderItems(items, {
          existingItemsMap,
          allowNonPublished: true,
        });

      const taxes = existingOrder.taxes ?? 0;
      const total = Math.max(
        0,
        subtotal + parsedShippingFee + taxes - parsedDiscount,
      );

      const normalizedShipping = {
        country: shippingAddress.country?.trim() || "Bangladesh",
        address: shippingAddress.address.trim(),
        district: shippingAddress.district.trim(),
        thana: shippingAddress.thana?.trim() || "",
      };

      const normalizedBilling =
        deliveryAddressType === "different" && billingAddress?.address
          ? {
              country:
                billingAddress.country?.trim() || normalizedShipping.country,
              address: billingAddress.address.trim(),
              district: billingAddress.district!.trim(),
              thana: billingAddress.thana?.trim() || "",
            }
          : normalizedShipping;

      const typedStatus = orderStatus as OrderStatusValue;
      const setPayload: Record<string, unknown> = {
        userId: validUserId,
        customer: {
          fullName: customer.fullName.trim(),
          companyName: customer.companyName?.trim() || "",
          email: customer.email?.trim().toLowerCase() || "",
          phone: customer.phone.trim(),
        },
        shippingAddress: normalizedShipping,
        billingAddress: normalizedBilling,
        deliveryAddressType,
        items: verifiedItems,
        orderStatus: typedStatus,
        paymentStatus,
        totalItems,
        subtotal,
        shippingFee: parsedShippingFee,
        couponDiscount: parsedDiscount,
        total,
      };
      if (typedStatus !== existingOrder.orderStatus) {
        setPayload[`statusTimestamps.${STATUS_TIMESTAMP_FIELD[typedStatus]}`] =
          new Date();
      }

      const updatedOrder = await Order.findByIdAndUpdate(
        id,
        {
          $set: setPayload,
        },
        { returnDocument: "after", runValidators: true },
      ).lean();

      res.status(200).json({
        message: "Order updated successfully.",
        order: updatedOrder,
      });
    } catch (err) {
      if (
        err instanceof OrderValidationError ||
        err instanceof OtpValidationError ||
        err instanceof SmsServiceError
      ) {
        res.status(err.statusCode).json({ message: err.message });
        return;
      }
      throw err;
    }
  } catch (error) {
    next(error);
  }
};

const normalizePhoneDigits = (value: string) => {
  const digits = value.replace(/\D/g, "");
  if (digits.startsWith("880") && digits.length === 13) {
    return digits.slice(2);
  }
  return digits;
};

export const trackOrder = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { orderId, contact } = (req.body || {}) as {
      orderId?: string;
      contact?: string;
    };

    const cleanOrderId = String(orderId || "")
      .trim()
      .replace(/^#/, "");
    const cleanContact = String(contact || "").trim();

    if (!cleanOrderId || !cleanContact) {
      res.status(400).json({
        message: "Order ID and Email or Phone Number are required.",
      });
      return;
    }

    const order = await Order.findOne({
      orderNumber: new RegExp(`^${escapeRegex(cleanOrderId)}$`, "i"),
    }).lean();

    if (!order) {
      res.status(404).json({
        message: "No order found matching the provided Order ID and contact.",
      });
      return;
    }

    const isEmailInput = cleanContact.includes("@");
    let isMatched = false;

    if (isEmailInput) {
      const orderEmail = (order.customer?.email || "").trim().toLowerCase();
      isMatched = Boolean(orderEmail && orderEmail === cleanContact.toLowerCase());
    } else {
      const inputDigits = normalizePhoneDigits(cleanContact);
      const orderDigits = normalizePhoneDigits(order.customer?.phone || "");
      isMatched = Boolean(inputDigits && orderDigits && inputDigits === orderDigits);
    }

    if (!isMatched) {
      res.status(404).json({
        message: "No order found matching the provided Order ID and contact.",
      });
      return;
    }

    res.status(200).json({
      order: {
        orderNumber: order.orderNumber,
        orderStatus: order.orderStatus,
        statusTimestamps: order.statusTimestamps || {
          orderPlacedAt: order.createdAt,
        },
        createdAt: order.createdAt,
        updatedAt: order.updatedAt,
        totalItems: order.totalItems,
        total: order.total,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        items: (order.items || []).map((item) => ({
          productId: item.productId,
          variantId: item.variantId,
          title: item.title,
          image: item.image,
          variantOptions: item.variantOptions,
          quantity: item.quantity,
        })),
        courier: order.courier
          ? {
              provider: order.courier.provider,
              trackingCode: order.courier.trackingCode,
              status: order.courier.status,
              trackingMessage: order.courier.trackingMessage,
              bookedAt: order.courier.bookedAt,
              lastSyncedAt: order.courier.lastSyncedAt,
              trackingHistory: order.courier.trackingHistory,
            }
          : undefined,
      },
    });
  } catch (error) {
    next(error);
  }
};

import crypto from "node:crypto";
import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { Product } from "../models/Product.js";
const generateOrderNumber = () => {
    const now = new Date();
    const datePart = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
    const randomPart = crypto.randomBytes(3).toString("hex").toUpperCase();
    return `FRM-${datePart}-${randomPart}`;
};
export const createOrder = async (req, res, next) => {
    try {
        const { customer, shippingAddress, billingAddress, deliveryAddressType = "same", items, paymentMethod = "cash_on_delivery", } = req.body;
        if (!customer?.fullName?.trim() ||
            !customer?.email?.trim() ||
            !customer?.phone?.trim()) {
            res.status(400).json({
                message: "Full name, email, and phone are required.",
            });
            return;
        }
        if (!shippingAddress?.address?.trim() ||
            !shippingAddress?.district?.trim()) {
            res.status(400).json({
                message: "Shipping address and district are required.",
            });
            return;
        }
        if (deliveryAddressType === "different" &&
            (!billingAddress?.address?.trim() || !billingAddress?.district?.trim())) {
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
        const productIds = items.map((item) => item.productId);
        const validIds = productIds.filter((id) => mongoose.Types.ObjectId.isValid(id));
        if (validIds.length !== productIds.length) {
            res.status(400).json({ message: "Invalid product ID in order items." });
            return;
        }
        const products = await Product.find({
            _id: { $in: validIds },
            status: "published",
        }).lean();
        const productMap = new Map(products.map((p) => [String(p._id), p]));
        let subtotal = 0;
        let totalItems = 0;
        const verifiedItems = [];
        for (const item of items) {
            const quantity = Number(item.quantity);
            if (!Number.isInteger(quantity) || quantity < 1) {
                res.status(400).json({ message: "Invalid item quantity." });
                return;
            }
            const product = productMap.get(item.productId);
            if (!product) {
                res.status(404).json({
                    message: "One or more products in your cart are no longer available.",
                });
                return;
            }
            let unitPrice = typeof product.salePrice === "number" && product.salePrice >= 0
                ? product.salePrice
                : product.regularPrice;
            let sku = product.sku || "";
            let image = product.images?.find((img) => img.isPrimary)?.url ||
                product.images?.[0]?.url ||
                "";
            let variantOptions;
            if (item.variantId && Array.isArray(product.variants)) {
                const variant = product.variants.find((v) => String(v._id) === item.variantId && v.isActive !== false);
                if (!variant) {
                    res.status(404).json({
                        message: `Selected variant for "${product.title}" is unavailable.`,
                    });
                    return;
                }
                if (typeof variant.stock === "number" && variant.stock < quantity) {
                    res.status(400).json({
                        message: `Insufficient stock for "${product.title}".`,
                    });
                    return;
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
                            : variant.options;
                }
            }
            else if (typeof product.stock === "number" &&
                product.stock < quantity) {
                res.status(400).json({
                    message: `Insufficient stock for "${product.title}".`,
                });
                return;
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
        }
        // Shipping fee placeholder until courier aggregator API is integrated
        const shippingFee = 0;
        const taxes = 0;
        const couponDiscount = 0;
        const total = Math.max(0, subtotal + shippingFee + taxes - couponDiscount);
        const normalizedShipping = {
            country: shippingAddress.country?.trim() || "Bangladesh",
            address: shippingAddress.address.trim(),
            district: shippingAddress.district.trim(),
            thana: shippingAddress.thana?.trim() || "",
        };
        const normalizedBilling = deliveryAddressType === "different" && billingAddress?.address
            ? {
                country: billingAddress.country?.trim() || normalizedShipping.country,
                address: billingAddress.address.trim(),
                district: billingAddress.district.trim(),
                thana: billingAddress.thana?.trim() || "",
            }
            : normalizedShipping;
        const order = await Order.create({
            orderNumber: generateOrderNumber(),
            userId: req.dbUser?._id || undefined,
            customer: {
                fullName: customer.fullName.trim(),
                companyName: customer.companyName?.trim() || "",
                email: customer.email.trim().toLowerCase(),
                phone: customer.phone.trim(),
            },
            shippingAddress: normalizedShipping,
            billingAddress: normalizedBilling,
            deliveryAddressType,
            items: verifiedItems,
            paymentMethod: "cash_on_delivery",
            paymentStatus: "unpaid",
            orderStatus: "pending",
            totalItems,
            subtotal,
            shippingFee,
            taxes,
            couponDiscount,
            total,
        });
        res.status(201).json({
            message: "Order placed successfully.",
            order,
        });
    }
    catch (error) {
        next(error);
    }
};
export const getMyOrders = async (req, res, next) => {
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
    }
    catch (error) {
        next(error);
    }
};
export const getAllOrders = async (req, res, next) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
        const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
        const filter = {};
        if (status) {
            filter.orderStatus = status;
        }
        const [orders, totalCount] = await Promise.all([
            Order.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            Order.countDocuments(filter),
        ]);
        res.status(200).json({
            orders,
            pagination: {
                page,
                limit,
                totalCount,
                totalPages: Math.ceil(totalCount / limit),
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const getOrderById = async (req, res, next) => {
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
        const isStaff = req.dbUser?.role === "admin" || req.dbUser?.role === "member";
        const isOwner = order.userId && String(order.userId) === String(req.dbUser?._id);
        if (!isStaff && !isOwner) {
            res.status(403).json({ message: "Forbidden" });
            return;
        }
        res.status(200).json({ order });
    }
    catch (error) {
        next(error);
    }
};
export const updateOrderStatus = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid order ID" });
            return;
        }
        const { orderStatus, paymentStatus } = req.body;
        const update = {};
        if (orderStatus)
            update.orderStatus = orderStatus;
        if (paymentStatus)
            update.paymentStatus = paymentStatus;
        if (Object.keys(update).length === 0) {
            res.status(400).json({ message: "No status fields provided to update." });
            return;
        }
        const order = await Order.findByIdAndUpdate(id, { $set: update }, { new: true, runValidators: true }).lean();
        if (!order) {
            res.status(404).json({ message: "Order not found" });
            return;
        }
        res.status(200).json({ message: "Order updated", order });
    }
    catch (error) {
        next(error);
    }
};

import { fetchGa4TrafficBySource } from "../lib/ga4.js";
import { getAutomasBalance } from "../lib/sms.js";
import { steadfastService } from "../lib/steadfast.js";
import { emitDashboardInvalidate } from "../socket/index.js";
import { Order } from "../models/Order.js";
import { TRAFFIC_SOURCE_VALUES, TrafficStat, } from "../models/TrafficStat.js";
const RANGE_DAYS = {
    "7d": 7,
    "30d": 30,
    "6m": 180,
    "1y": 365,
};
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const toDhakaDateKey = (date) => {
    const shifted = new Date(date.getTime() + DHAKA_OFFSET_MS);
    return shifted.toISOString().slice(0, 10);
};
const calcDelta = (current, previous) => {
    if (previous === 0) {
        if (current === 0)
            return { delta: "0.0%", isPositive: true };
        return { delta: "+100%", isPositive: true };
    }
    const pct = ((current - previous) / previous) * 100;
    const sign = pct >= 0 ? "+" : "";
    return {
        delta: `${sign}${pct.toFixed(1)}%`,
        isPositive: pct >= 0,
    };
};
const mapOrderStatusLabel = (status) => {
    switch (status) {
        case "delivered":
            return "Delivered";
        case "cancelled":
            return "Cancelled";
        case "on_the_way":
            return "On the Way";
        case "in_progress":
            return "In Progress";
        default:
            return "Pending";
    }
};
export const trackFirstPartyVisit = async (req, res, next) => {
    try {
        const rawSource = String(req.body?.source || "organic").toLowerCase();
        const source = TRAFFIC_SOURCE_VALUES.includes(rawSource)
            ? rawSource
            : "organic";
        const todayKey = toDhakaDateKey(new Date());
        await TrafficStat.findOneAndUpdate({ date: todayKey }, { $inc: { [source]: 1 } }, { upsert: true, new: true });
        emitDashboardInvalidate("visit");
        res.status(200).json({ ok: true, source, date: todayKey });
    }
    catch (error) {
        next(error);
    }
};
export const getDashboardOverview = async (req, res, next) => {
    try {
        const rawRange = String(req.query.range || "30d");
        const range = rawRange in RANGE_DAYS ? rawRange : "30d";
        const days = RANGE_DAYS[range];
        const now = new Date();
        const currentStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        const prevStart = new Date(currentStart.getTime() - days * 24 * 60 * 60 * 1000);
        const heatmapStart = new Date(now.getTime() - 112 * 24 * 60 * 60 * 1000);
        const rangeLabelMap = {
            "7d": "vs Last Week",
            "30d": "vs Last Month",
            "6m": "vs Prev 6M",
            "1y": "vs Last Year",
        };
        const deltaLabel = rangeLabelMap[range];
        // Fetch external balances & GA4 traffic in parallel with DB queries
        const [courierBalanceRes, smsBalanceRes, ga4Res, currentOrdersAgg, prevOrdersAgg, pendingOrdersCount, recentOrdersDocs, topProductsAgg, trafficOrdersAgg, firstPartyTrafficAgg, seriesAgg, heatmapAgg,] = await Promise.all([
            steadfastService.getBalance().catch(() => ({ current_balance: 0 })),
            getAutomasBalance(),
            fetchGa4TrafficBySource(days),
            Order.aggregate([
                {
                    $match: {
                        createdAt: { $gte: currentStart, $lte: now },
                    },
                },
                {
                    $group: {
                        _id: null,
                        nonCancelledOrders: {
                            $sum: { $cond: [{ $ne: ["$orderStatus", "cancelled"] }, 1, 0] },
                        },
                        nonCancelledRevenue: {
                            $sum: {
                                $cond: [{ $ne: ["$orderStatus", "cancelled"] }, "$total", 0],
                            },
                        },
                        deliveredOrders: {
                            $sum: { $cond: [{ $eq: ["$orderStatus", "delivered"] }, 1, 0] },
                        },
                        deliveredRevenue: {
                            $sum: {
                                $cond: [{ $eq: ["$orderStatus", "delivered"] }, "$total", 0],
                            },
                        },
                        cancelledOrders: {
                            $sum: { $cond: [{ $eq: ["$orderStatus", "cancelled"] }, 1, 0] },
                        },
                        customers: { $addToSet: "$customer.phone" },
                    },
                },
            ]),
            Order.aggregate([
                {
                    $match: {
                        createdAt: { $gte: prevStart, $lt: currentStart },
                    },
                },
                {
                    $group: {
                        _id: null,
                        nonCancelledOrders: {
                            $sum: { $cond: [{ $ne: ["$orderStatus", "cancelled"] }, 1, 0] },
                        },
                        nonCancelledRevenue: {
                            $sum: {
                                $cond: [{ $ne: ["$orderStatus", "cancelled"] }, "$total", 0],
                            },
                        },
                        deliveredOrders: {
                            $sum: { $cond: [{ $eq: ["$orderStatus", "delivered"] }, 1, 0] },
                        },
                        deliveredRevenue: {
                            $sum: {
                                $cond: [{ $eq: ["$orderStatus", "delivered"] }, "$total", 0],
                            },
                        },
                        customers: { $addToSet: "$customer.phone" },
                    },
                },
            ]),
            Order.countDocuments({
                orderStatus: { $in: ["order_placed", "accepted", "in_progress"] },
            }),
            Order.find({})
                .sort({ createdAt: -1 })
                .limit(10)
                .populate("items.productId", "productType images")
                .lean(),
            Order.aggregate([
                {
                    $match: {
                        createdAt: { $gte: currentStart, $lte: now },
                        orderStatus: { $ne: "cancelled" },
                    },
                },
                { $unwind: "$items" },
                {
                    $group: {
                        _id: "$items.productId",
                        name: { $first: "$items.title" },
                        image: { $first: "$items.image" },
                        earnings: { $sum: "$items.lineTotal" },
                    },
                },
                { $sort: { earnings: -1 } },
                { $limit: 3 },
            ]),
            Order.aggregate([
                {
                    $match: {
                        createdAt: { $gte: currentStart, $lte: now },
                        orderStatus: { $ne: "cancelled" },
                    },
                },
                {
                    $group: {
                        _id: { $ifNull: ["$trafficSource", "organic"] },
                        orders: { $sum: 1 },
                        revenue: { $sum: "$total" },
                    },
                },
            ]),
            TrafficStat.aggregate([
                {
                    $match: {
                        date: { $gte: toDhakaDateKey(currentStart) },
                    },
                },
                {
                    $group: {
                        _id: null,
                        facebook: { $sum: "$facebook" },
                        google: { $sum: "$google" },
                        youtube: { $sum: "$youtube" },
                        organic: { $sum: "$organic" },
                    },
                },
            ]),
            Order.aggregate([
                {
                    $match: {
                        createdAt: { $gte: currentStart, $lte: now },
                        orderStatus: { $ne: "cancelled" },
                    },
                },
                {
                    $group: {
                        _id: {
                            $dateToString: {
                                format: range === "7d" || range === "30d" ? "%Y-%m-%d" : "%Y-%m",
                                date: "$createdAt",
                                timezone: "+06:00",
                            },
                        },
                        orders: { $sum: 1 },
                        revenue: { $sum: "$total" },
                    },
                },
                { $sort: { _id: 1 } },
            ]),
            Order.aggregate([
                {
                    $match: {
                        createdAt: { $gte: heatmapStart, $lte: now },
                        orderStatus: { $ne: "cancelled" },
                    },
                },
                {
                    $group: {
                        _id: {
                            $dateToString: {
                                format: "%Y-%m-%d",
                                date: "$createdAt",
                                timezone: "+06:00",
                            },
                        },
                        orders: { $sum: 1 },
                        revenue: { $sum: "$total" },
                    },
                },
            ]),
        ]);
        const cur = currentOrdersAgg[0] || {
            nonCancelledOrders: 0,
            nonCancelledRevenue: 0,
            deliveredOrders: 0,
            deliveredRevenue: 0,
            cancelledOrders: 0,
            customers: [],
        };
        const prev = prevOrdersAgg[0] || {
            nonCancelledOrders: 0,
            nonCancelledRevenue: 0,
            deliveredOrders: 0,
            deliveredRevenue: 0,
            customers: [],
        };
        const salesDelta = calcDelta(cur.nonCancelledOrders, prev.nonCancelledOrders);
        const revDelta = calcDelta(cur.nonCancelledRevenue, prev.nonCancelledRevenue);
        const custDelta = calcDelta(cur.customers?.length || 0, prev.customers?.length || 0);
        const delivOrdersDelta = calcDelta(cur.deliveredOrders, prev.deliveredOrders);
        const delivRevDelta = calcDelta(cur.deliveredRevenue, prev.deliveredRevenue);
        const courierBalance = Number(courierBalanceRes?.current_balance ?? 0);
        const kpis = [
            {
                id: "sales",
                title: "Total Sales",
                value: cur.nonCancelledOrders.toLocaleString("en-BD"),
                delta: salesDelta.delta,
                deltaLabel,
                isPositive: salesDelta.isPositive,
                href: "/dashboard/orders",
            },
            {
                id: "revenue",
                title: "Total Revenue",
                value: `৳${cur.nonCancelledRevenue.toLocaleString("en-BD")}`,
                delta: revDelta.delta,
                deltaLabel,
                isPositive: revDelta.isPositive,
                href: "/dashboard/orders",
            },
            {
                id: "customers",
                title: "Active Customers",
                value: (cur.customers?.length || 0).toLocaleString("en-BD"),
                delta: custDelta.delta,
                deltaLabel: "Unique Buyers",
                isPositive: custDelta.isPositive,
                href: "/dashboard/users",
            },
            {
                id: "pending",
                title: "Pending Orders",
                value: pendingOrdersCount.toLocaleString("en-BD"),
                delta: `${pendingOrdersCount > 0 ? "Active" : "Clear"}`,
                deltaLabel: "Needs Action",
                isPositive: pendingOrdersCount === 0,
                href: "/dashboard/orders",
            },
            {
                id: "courier",
                title: "Courier Balance",
                value: `৳${Math.round(courierBalance).toLocaleString("en-BD")}`,
                delta: "Steadfast",
                deltaLabel: "Current Wallet",
                isPositive: true,
                href: "/dashboard/courier",
            },
            {
                id: "sms",
                title: "SMS Balance",
                value: smsBalanceRes.available
                    ? `৳${smsBalanceRes.balance.toLocaleString("en-BD", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                    })}`
                    : "৳0",
                delta: smsBalanceRes.available ? "Automas" : "Check API",
                deltaLabel: "SMS Wallet",
                isPositive: smsBalanceRes.available && smsBalanceRes.balance > 0,
                href: "/dashboard/orders",
            },
        ];
        const completedDenominator = cur.deliveredOrders + cur.cancelledOrders;
        const deliveryRate = completedDenominator > 0
            ? (cur.deliveredOrders / completedDenominator) * 100
            : 0;
        // Profit/Revenue series formatted for Recharts
        const profitSeries = seriesAgg.map((pt) => {
            const dateObj = pt._id.length === 10
                ? new Date(`${pt._id}T00:00:00`)
                : new Date(`${pt._id}-01T00:00:00`);
            const label = range === "7d"
                ? dateObj.toLocaleDateString("en-US", { weekday: "short" })
                : range === "30d"
                    ? dateObj.toLocaleDateString("en-US", {
                        day: "numeric",
                        month: "short",
                    })
                    : dateObj.toLocaleDateString("en-US", { month: "short" });
            const fullLabel = pt._id.length === 10
                ? dateObj.toLocaleDateString("en-US", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                })
                : dateObj.toLocaleDateString("en-US", {
                    month: "long",
                    year: "numeric",
                });
            return {
                label,
                fullLabel,
                orders: pt.orders,
                revenue: pt.revenue,
            };
        });
        // Traffic sources combining GA4 (if available) or First-Party visits + Order attribution
        const fp = firstPartyTrafficAgg[0] || {
            facebook: 0,
            google: 0,
            youtube: 0,
            organic: 0,
        };
        const visitorsBySource = ga4Res.available
            ? ga4Res.visitors
            : {
                facebook: fp.facebook || 0,
                google: fp.google || 0,
                youtube: fp.youtube || 0,
                organic: fp.organic || 0,
            };
        const orderStatsBySource = {
            facebook: { orders: 0, revenue: 0 },
            google: { orders: 0, revenue: 0 },
            youtube: { orders: 0, revenue: 0 },
            organic: { orders: 0, revenue: 0 },
        };
        for (const row of trafficOrdersAgg) {
            const key = TRAFFIC_SOURCE_VALUES.includes(row._id)
                ? row._id
                : "organic";
            orderStatsBySource[key] = {
                orders: row.orders,
                revenue: row.revenue,
            };
        }
        const totalVisitors = TRAFFIC_SOURCE_VALUES.reduce((sum, k) => sum + visitorsBySource[k], 0);
        const totalOrdersAttributed = TRAFFIC_SOURCE_VALUES.reduce((sum, k) => sum + orderStatsBySource[k].orders, 0);
        const sourceMeta = {
            facebook: { name: "Facebook", color: "#7b1f12" },
            google: { name: "Google", color: "#c89b6d" },
            youtube: { name: "YouTube", color: "#2563eb" },
            organic: { name: "Organic", color: "#16a34a" },
        };
        const trafficSources = TRAFFIC_SOURCE_VALUES.map((id) => {
            const visitors = visitorsBySource[id];
            const ord = orderStatsBySource[id];
            const percentage = totalVisitors > 0
                ? (visitors / totalVisitors) * 100
                : totalOrdersAttributed > 0
                    ? (ord.orders / totalOrdersAttributed) * 100
                    : 25;
            return {
                id,
                name: sourceMeta[id].name,
                visitors,
                orders: ord.orders,
                revenue: ord.revenue,
                percentage: Number(percentage.toFixed(1)),
                color: sourceMeta[id].color,
            };
        });
        // Top products
        const topEarningsSum = topProductsAgg.reduce((sum, item) => sum + item.earnings, 0);
        const topProducts = topProductsAgg.map((p) => ({
            id: String(p._id || p.name),
            name: p.name,
            image: p.image || "",
            category: "Product",
            percent: topEarningsSum > 0
                ? Math.round((p.earnings / topEarningsSum) * 100)
                : 0,
            earnings: p.earnings,
        }));
        // Recent orders
        const recentOrders = recentOrdersDocs.map((ord) => {
            const firstItem = ord.items?.[0];
            const populatedProduct = firstItem?.productId;
            return {
                id: String(ord._id),
                orderNumber: ord.orderNumber.startsWith("#")
                    ? ord.orderNumber
                    : `#${ord.orderNumber}`,
                productName: firstItem?.title || "Framed Item",
                productImage: firstItem?.image || populatedProduct?.images?.[0]?.url || "",
                extraProducts: Math.max(0, (ord.items?.length || 1) - 1),
                category: populatedProduct?.productType || "Framed Poster",
                customer: ord.customer?.fullName || "Customer",
                date: new Date(ord.createdAt).toLocaleDateString("en-GB", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                }),
                payment: ord.paymentMethod === "cash_on_delivery"
                    ? "Cash on Delivery"
                    : String(ord.paymentMethod || "COD"),
                amount: ord.total,
                status: mapOrderStatusLabel(ord.orderStatus),
            };
        });
        // Heatmap 112 days
        const heatmapMap = new Map();
        let maxOrders = 0;
        for (const h of heatmapAgg) {
            heatmapMap.set(h._id, { orders: h.orders, revenue: h.revenue });
            if (h.orders > maxOrders)
                maxOrders = h.orders;
        }
        const heatmap = [];
        for (let i = 111; i >= 0; i--) {
            const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
            const key = toDhakaDateKey(d);
            const entry = heatmapMap.get(key) || { orders: 0, revenue: 0 };
            let level = 0;
            if (entry.orders > 0 && maxOrders > 0) {
                const ratio = entry.orders / maxOrders;
                if (ratio <= 0.25)
                    level = 1;
                else if (ratio <= 0.5)
                    level = 2;
                else if (ratio <= 0.75)
                    level = 3;
                else
                    level = 4;
            }
            heatmap.push({
                date: key,
                orders: entry.orders,
                revenue: entry.revenue,
                level,
            });
        }
        res.json({
            range,
            trafficSourceProvider: ga4Res.available ? "ga4" : "first_party",
            ga4Configured: ga4Res.configured,
            kpis,
            profitHeadline: cur.nonCancelledRevenue,
            profitDelta: revDelta.delta,
            profitSeries,
            successRate: {
                rate: Number(deliveryRate.toFixed(1)),
                label: "Delivery Success",
                salesNumber: cur.deliveredOrders,
                salesDelta: delivOrdersDelta.delta,
                totalRevenue: cur.deliveredRevenue,
                revenueDelta: delivRevDelta.delta,
            },
            trafficSources,
            topProducts,
            recentOrders,
            heatmap,
        });
    }
    catch (error) {
        next(error);
    }
};

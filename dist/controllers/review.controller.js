import mongoose from "mongoose";
import { Order } from "../models/Order.js";
import { Product } from "../models/Product.js";
import { Review } from "../models/Review.js";
import { User } from "../models/User.js";
const recalculateProductRating = async (productId) => {
    const objectId = typeof productId === "string"
        ? new mongoose.Types.ObjectId(productId)
        : productId;
    const [stats] = await Review.aggregate([
        { $match: { productId: objectId, status: "approved" } },
        {
            $group: {
                _id: "$productId",
                averageRating: { $avg: "$rating" },
                reviewCount: { $sum: 1 },
            },
        },
    ]);
    await Product.findByIdAndUpdate(objectId, {
        averageRating: stats ? Number(stats.averageRating.toFixed(1)) : 0,
        reviewCount: stats ? stats.reviewCount : 0,
    });
};
export const getProductReviews = async (req, res, next) => {
    try {
        const productId = String(req.params.productId || "");
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            res.status(400).json({ message: "Invalid product ID" });
            return;
        }
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 4));
        const sortParam = String(req.query.sort || "newest");
        const sortStage = sortParam === "highest"
            ? { rating: -1, createdAt: -1 }
            : sortParam === "lowest"
                ? { rating: 1, createdAt: -1 }
                : { createdAt: -1 };
        const productObjectId = new mongoose.Types.ObjectId(productId);
        const approvedFilter = {
            productId: productObjectId,
            status: "approved",
        };
        const [reviews, totalReviews, ratingBreakdownAgg] = await Promise.all([
            Review.find(approvedFilter)
                .sort(sortStage)
                .skip((page - 1) * limit)
                .limit(limit)
                .populate("userId", "name avatar")
                .lean(),
            Review.countDocuments(approvedFilter),
            Review.aggregate([
                { $match: approvedFilter },
                {
                    $group: {
                        _id: "$rating",
                        count: { $sum: 1 },
                    },
                },
            ]),
        ]);
        const breakdown = {
            5: 0,
            4: 0,
            3: 0,
            2: 0,
            1: 0,
        };
        let ratingSum = 0;
        for (const row of ratingBreakdownAgg) {
            const star = Number(row._id);
            if (star >= 1 && star <= 5) {
                breakdown[star] = row.count;
                ratingSum += star * row.count;
            }
        }
        const averageRating = totalReviews > 0 ? Number((ratingSum / totalReviews).toFixed(1)) : 0;
        let canReview = false;
        let hasDeliveredOrder = false;
        let myReview = null;
        if (req.dbUser?._id) {
            const userObjectId = new mongoose.Types.ObjectId(req.dbUser._id);
            const [deliveredOrder, existingReview] = await Promise.all([
                Order.exists({
                    userId: userObjectId,
                    orderStatus: "delivered",
                    "items.productId": productObjectId,
                }),
                Review.findOne({
                    productId: productObjectId,
                    userId: userObjectId,
                })
                    .populate("userId", "name avatar")
                    .lean(),
            ]);
            hasDeliveredOrder = Boolean(deliveredOrder);
            myReview = existingReview || null;
            canReview = hasDeliveredOrder && !existingReview;
        }
        const totalPages = Math.max(1, Math.ceil(totalReviews / limit));
        const from = totalReviews === 0 ? 0 : (page - 1) * limit + 1;
        const to = Math.min(page * limit, totalReviews);
        res.status(200).json({
            reviews,
            summary: {
                averageRating,
                totalReviews,
                breakdown,
            },
            pagination: {
                page,
                limit,
                totalReviews,
                totalPages,
                from,
                to,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1,
            },
            viewer: {
                isAuthenticated: Boolean(req.dbUser?._id),
                hasDeliveredOrder,
                canReview,
                myReview,
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const createReview = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        if (!firebaseUid) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const dbUser = await User.findOne({ firebaseUid })
            .select("_id name email")
            .lean();
        if (!dbUser) {
            res.status(404).json({ message: "User account not found" });
            return;
        }
        const productId = String(req.body?.productId || "");
        const rating = Number(req.body?.rating);
        const title = typeof req.body?.title === "string" ? req.body.title.trim() : "";
        const comment = typeof req.body?.comment === "string" ? req.body.comment.trim() : "";
        const rawImages = Array.isArray(req.body?.images) ? req.body.images : [];
        if (!mongoose.Types.ObjectId.isValid(productId)) {
            res.status(400).json({ message: "Invalid product ID" });
            return;
        }
        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            res.status(400).json({ message: "Rating must be between 1 and 5" });
            return;
        }
        if (!title) {
            res.status(400).json({ message: "Review title is required" });
            return;
        }
        if (!comment) {
            res.status(400).json({ message: "Detailed review is required" });
            return;
        }
        if (rawImages.length > 4) {
            res.status(400).json({ message: "Maximum 4 images allowed per review" });
            return;
        }
        const productExists = await Product.exists({ _id: productId });
        if (!productExists) {
            res.status(404).json({ message: "Product not found" });
            return;
        }
        const deliveredOrder = await Order.findOne({
            userId: dbUser._id,
            orderStatus: "delivered",
            "items.productId": new mongoose.Types.ObjectId(productId),
        })
            .select("_id")
            .lean();
        if (!deliveredOrder) {
            res.status(403).json({
                message: "Only customers who have received this product can leave a review",
            });
            return;
        }
        const existingReview = await Review.exists({
            productId,
            userId: dbUser._id,
        });
        if (existingReview) {
            res.status(409).json({
                message: "You have already submitted a review for this product",
            });
            return;
        }
        const images = rawImages
            .filter((img) => img && typeof img.url === "string" && img.url.trim().length > 0)
            .map((img) => ({
            url: img.url.trim(),
            publicId: typeof img.publicId === "string" ? img.publicId.trim() : "",
        }));
        const review = await Review.create({
            productId,
            userId: dbUser._id,
            orderId: deliveredOrder._id,
            rating,
            title,
            comment,
            images,
            isVerifiedPurchase: true,
            status: "pending",
        });
        res.status(201).json({
            message: "Review submitted and is pending admin approval",
            review,
        });
    }
    catch (error) {
        next(error);
    }
};
export const getAdminReviews = async (req, res, next) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 15));
        const statusParam = String(req.query.status || "all");
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const filter = {};
        if (["pending", "approved", "rejected"].includes(statusParam)) {
            filter.status = statusParam;
        }
        if (search) {
            filter.$or = [
                { title: { $regex: search, $options: "i" } },
                { comment: { $regex: search, $options: "i" } },
            ];
        }
        const [reviews, totalReviews, statusCountsAgg] = await Promise.all([
            Review.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .populate("userId", "name email avatar")
                .populate("productId", "title slug category categorySlug images")
                .lean(),
            Review.countDocuments(filter),
            Review.aggregate([
                {
                    $group: {
                        _id: "$status",
                        count: { $sum: 1 },
                    },
                },
            ]),
        ]);
        const counts = {
            all: 0,
            pending: 0,
            approved: 0,
            rejected: 0,
        };
        for (const row of statusCountsAgg) {
            const key = String(row._id);
            if (key in counts) {
                counts[key] = row.count;
                counts.all += row.count;
            }
        }
        const totalPages = Math.max(1, Math.ceil(totalReviews / limit));
        res.status(200).json({
            reviews,
            counts,
            pagination: {
                page,
                limit,
                totalReviews,
                totalPages,
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1,
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateReviewStatus = async (req, res, next) => {
    try {
        const reviewId = String(req.params.reviewId || "");
        const status = String(req.body?.status || "");
        if (!mongoose.Types.ObjectId.isValid(reviewId)) {
            res.status(400).json({ message: "Invalid review ID" });
            return;
        }
        if (!["pending", "approved", "rejected"].includes(status)) {
            res.status(400).json({ message: "Invalid status value" });
            return;
        }
        const review = await Review.findByIdAndUpdate(reviewId, { status }, { new: true });
        if (!review) {
            res.status(404).json({ message: "Review not found" });
            return;
        }
        await recalculateProductRating(review.productId);
        res.status(200).json({
            message: `Review marked as ${status}`,
            review,
        });
    }
    catch (error) {
        next(error);
    }
};
export const deleteAdminReview = async (req, res, next) => {
    try {
        const reviewId = String(req.params.reviewId || "");
        if (!mongoose.Types.ObjectId.isValid(reviewId)) {
            res.status(400).json({ message: "Invalid review ID" });
            return;
        }
        const review = await Review.findByIdAndDelete(reviewId);
        if (!review) {
            res.status(404).json({ message: "Review not found" });
            return;
        }
        await recalculateProductRating(review.productId);
        res.status(200).json({ message: "Review deleted successfully" });
    }
    catch (error) {
        next(error);
    }
};

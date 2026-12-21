import mongoose from "mongoose";
import { Category } from "../models/Category.js";
import { Product } from "../models/Product.js";
const resolveCategoryFields = async (payload) => {
    let category = typeof payload.category === "string" ? payload.category.trim() : "";
    let categoryId = typeof payload.categoryId === "string" &&
        mongoose.Types.ObjectId.isValid(payload.categoryId)
        ? payload.categoryId
        : undefined;
    if (categoryId) {
        const catDoc = await Category.findById(categoryId).select("_id name").lean();
        if (catDoc) {
            category = catDoc.name;
            categoryId = String(catDoc._id);
        }
    }
    else if (category) {
        const catDoc = await Category.findOne({ name: category })
            .select("_id name")
            .lean();
        if (catDoc) {
            categoryId = String(catDoc._id);
        }
    }
    let subcategory = typeof payload.subcategory === "string" ? payload.subcategory.trim() : "";
    let subcategoryId = typeof payload.subcategoryId === "string" &&
        mongoose.Types.ObjectId.isValid(payload.subcategoryId)
        ? payload.subcategoryId
        : undefined;
    if (subcategoryId) {
        const subDoc = await Category.findById(subcategoryId)
            .select("_id name")
            .lean();
        if (subDoc) {
            subcategory = subDoc.name;
            subcategoryId = String(subDoc._id);
        }
    }
    else if (subcategory) {
        const subDoc = await Category.findOne({ name: subcategory })
            .select("_id name")
            .lean();
        if (subDoc) {
            subcategoryId = String(subDoc._id);
        }
    }
    else {
        subcategory = "";
        subcategoryId = undefined;
    }
    return { category, categoryId, subcategory, subcategoryId };
};
const normalizeSlug = (value) => value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
export const checkSlugAvailability = async (req, res, next) => {
    try {
        const rawSlug = typeof req.query.slug === "string" ? req.query.slug : "";
        const excludeId = typeof req.query.excludeId === "string" ? req.query.excludeId.trim() : "";
        const slug = normalizeSlug(rawSlug);
        if (!slug) {
            res.status(400).json({ available: false, message: "Slug is required" });
            return;
        }
        const query = { slug };
        if (excludeId) {
            query._id = { $ne: excludeId };
        }
        const existing = await Product.findOne(query).select("_id").lean();
        res.status(200).json({
            slug,
            available: !existing,
        });
    }
    catch (error) {
        next(error);
    }
};
export const createProduct = async (req, res, next) => {
    try {
        const payload = req.body ?? {};
        const title = typeof payload.title === "string" ? payload.title.trim() : "";
        const category = typeof payload.category === "string" ? payload.category.trim() : "";
        if (!title) {
            res.status(400).json({ message: "Product title is required" });
            return;
        }
        if (!category) {
            res.status(400).json({ message: "Product category is required" });
            return;
        }
        const slug = normalizeSlug(typeof payload.slug === "string" && payload.slug.trim()
            ? payload.slug
            : title);
        if (!slug) {
            res.status(400).json({ message: "Valid product slug is required" });
            return;
        }
        const existingSlug = await Product.findOne({ slug }).select("_id").lean();
        if (existingSlug) {
            res.status(409).json({
                message: `A product with slug "${slug}" already exists`,
            });
            return;
        }
        const regularPrice = Number(payload.regularPrice);
        if (Number.isNaN(regularPrice) || regularPrice < 0) {
            res
                .status(400)
                .json({ message: "Valid regularPrice (BDT) is required" });
            return;
        }
        if (payload.salePrice !== undefined &&
            payload.salePrice !== null &&
            payload.salePrice !== "") {
            const salePrice = Number(payload.salePrice);
            if (Number.isNaN(salePrice) || salePrice < 0 || salePrice > regularPrice) {
                res.status(400).json({
                    message: "Sale price must be between 0 and regular price",
                });
                return;
            }
        }
        const sku = typeof payload.sku === "string" && payload.sku.trim()
            ? payload.sku.trim()
            : undefined;
        if (sku) {
            const existingSku = await Product.findOne({ sku }).select("_id").lean();
            if (existingSku) {
                res.status(409).json({
                    message: `A product with SKU "${sku}" already exists`,
                });
                return;
            }
        }
        const resolvedCategories = await resolveCategoryFields(payload);
        const product = await Product.create({
            ...payload,
            title,
            slug,
            category: resolvedCategories.category || category,
            categoryId: resolvedCategories.categoryId,
            subcategory: resolvedCategories.subcategory,
            subcategoryId: resolvedCategories.subcategoryId,
            sku,
            regularPrice,
            publishedAt: payload.status === "published" && !payload.publishedAt
                ? new Date()
                : payload.publishedAt,
            createdBy: req.dbUser?._id,
            updatedBy: req.dbUser?._id,
        });
        res.status(201).json({
            message: "Product created successfully",
            product,
        });
    }
    catch (error) {
        if (error?.code === 11000) {
            const duplicateField = Object.keys(error.keyPattern ?? {})[0] || "field";
            res.status(409).json({
                message: `Duplicate ${duplicateField} value already exists`,
            });
            return;
        }
        next(error);
    }
};
export const getAllProducts = async (req, res, next) => {
    try {
        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 100);
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const status = typeof req.query.status === "string" ? req.query.status.trim() : "";
        const visibility = typeof req.query.visibility === "string" ? req.query.visibility.trim() : "";
        const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
        const filter = {};
        if (status)
            filter.status = status;
        if (visibility) {
            const visibilityValues = visibility
                .split(",")
                .map((v) => v.trim())
                .filter(Boolean);
            filter.visibility =
                visibilityValues.length > 1
                    ? { $in: visibilityValues }
                    : visibilityValues[0];
        }
        if (category)
            filter.category = category;
        if (search) {
            filter.$or = [
                { title: { $regex: search, $options: "i" } },
                { slug: { $regex: search, $options: "i" } },
                { sku: { $regex: search, $options: "i" } },
                { category: { $regex: search, $options: "i" } },
                { tags: { $regex: search, $options: "i" } },
            ];
        }
        const totalProducts = await Product.countDocuments(filter);
        const totalPages = Math.max(Math.ceil(totalProducts / limit), 1);
        const skip = (page - 1) * limit;
        const rawProducts = await Product.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .populate("categoryId", "slug")
            .lean();
        const products = rawProducts.map((product) => {
            const populatedCat = product.categoryId &&
                typeof product.categoryId === "object" &&
                "slug" in product.categoryId
                ? product.categoryId
                : null;
            return {
                ...product,
                categoryId: populatedCat
                    ? String(populatedCat._id)
                    : product.categoryId,
                categorySlug: populatedCat?.slug ?? "",
            };
        });
        res.status(200).json({
            products,
            pagination: {
                page,
                limit,
                totalProducts,
                totalPages,
                from: totalProducts === 0 ? 0 : skip + 1,
                to: Math.min(skip + limit, totalProducts),
                hasNextPage: page < totalPages,
                hasPrevPage: page > 1,
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const getProductById = async (req, res, next) => {
    try {
        const { id } = req.params;
        const product = await Product.findById(id).lean();
        if (!product) {
            res.status(404).json({ message: "Product not found" });
            return;
        }
        res.status(200).json({ product });
    }
    catch (error) {
        next(error);
    }
};
const formatPublicProduct = (product) => {
    const populatedCat = product.categoryId &&
        typeof product.categoryId === "object" &&
        "slug" in product.categoryId
        ? product.categoryId
        : null;
    return {
        ...product,
        categoryId: populatedCat ? String(populatedCat._id) : product.categoryId,
        categorySlug: populatedCat?.slug || normalizeSlug(product.category || ""),
    };
};
export const getProductBySlug = async (req, res, next) => {
    try {
        const rawSlug = typeof req.params.slug === "string" ? req.params.slug : "";
        const slug = normalizeSlug(rawSlug);
        if (!slug) {
            res.status(400).json({ message: "Product slug is required" });
            return;
        }
        const rawProduct = await Product.findOne({
            slug,
            status: "published",
            visibility: { $in: ["public", "featured"] },
        })
            .populate("categoryId", "slug")
            .lean();
        if (!rawProduct) {
            res.status(404).json({ message: "Product not found" });
            return;
        }
        const product = formatPublicProduct(rawProduct);
        const relatedFilter = {
            _id: { $ne: rawProduct._id },
            status: "published",
            visibility: { $in: ["public", "featured"] },
        };
        if (product.categoryId) {
            relatedFilter.categoryId = product.categoryId;
        }
        else if (product.category) {
            relatedFilter.category = product.category;
        }
        const rawRelated = await Product.find(relatedFilter)
            .sort({ createdAt: -1 })
            .limit(4)
            .populate("categoryId", "slug")
            .lean();
        const relatedProducts = rawRelated.map(formatPublicProduct);
        res.status(200).json({ product, relatedProducts });
    }
    catch (error) {
        next(error);
    }
};
export const updateProduct = async (req, res, next) => {
    try {
        const { id } = req.params;
        const payload = { ...(req.body ?? {}) };
        if (typeof payload.slug === "string" && payload.slug.trim()) {
            payload.slug = normalizeSlug(payload.slug);
            const existing = await Product.findOne({
                slug: payload.slug,
                _id: { $ne: id },
            })
                .select("_id")
                .lean();
            if (existing) {
                res.status(409).json({
                    message: `A product with slug "${payload.slug}" already exists`,
                });
                return;
            }
        }
        let unsetSku = false;
        if ("sku" in payload) {
            const trimmedSku = typeof payload.sku === "string" ? payload.sku.trim() : "";
            if (trimmedSku) {
                const existingSku = await Product.findOne({
                    sku: trimmedSku,
                    _id: { $ne: id },
                })
                    .select("_id")
                    .lean();
                if (existingSku) {
                    res.status(409).json({
                        message: `A product with SKU "${trimmedSku}" already exists`,
                    });
                    return;
                }
                payload.sku = trimmedSku;
            }
            else {
                delete payload.sku;
                unsetSku = true;
            }
        }
        if (payload.status === "published" && !payload.publishedAt) {
            payload.publishedAt = new Date();
        }
        if ("category" in payload ||
            "categoryId" in payload ||
            "subcategory" in payload ||
            "subcategoryId" in payload) {
            const resolvedCategories = await resolveCategoryFields(payload);
            if ("category" in payload || "categoryId" in payload) {
                payload.category = resolvedCategories.category;
                payload.categoryId = resolvedCategories.categoryId ?? null;
            }
            if ("subcategory" in payload || "subcategoryId" in payload) {
                payload.subcategory = resolvedCategories.subcategory;
                payload.subcategoryId = resolvedCategories.subcategoryId ?? null;
            }
        }
        const updateDoc = {
            $set: {
                ...payload,
                updatedBy: req.dbUser?._id,
            },
        };
        if (unsetSku) {
            updateDoc.$unset = { sku: 1 };
        }
        const updated = await Product.findByIdAndUpdate(id, updateDoc, {
            new: true,
            runValidators: true,
        });
        if (!updated) {
            res.status(404).json({ message: "Product not found" });
            return;
        }
        res.status(200).json({
            message: "Product updated successfully",
            product: updated,
        });
    }
    catch (error) {
        if (error?.code === 11000) {
            const duplicateField = Object.keys(error.keyPattern ?? {})[0] || "field";
            res.status(409).json({
                message: `Duplicate ${duplicateField} value already exists`,
            });
            return;
        }
        next(error);
    }
};
export const deleteProduct = async (req, res, next) => {
    try {
        const { id } = req.params;
        const deleted = await Product.findByIdAndDelete(id);
        if (!deleted) {
            res.status(404).json({ message: "Product not found" });
            return;
        }
        res.status(200).json({ message: "Product deleted successfully" });
    }
    catch (error) {
        next(error);
    }
};

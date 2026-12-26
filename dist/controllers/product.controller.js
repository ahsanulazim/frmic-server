import Fuse from "fuse.js";
import mongoose from "mongoose";
import { Category } from "../models/Category.js";
import { Product } from "../models/Product.js";
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
        const categorySlug = typeof req.query.categorySlug === "string"
            ? req.query.categorySlug.trim().toLowerCase()
            : "";
        const categoriesParam = typeof req.query.categories === "string"
            ? req.query.categories.trim()
            : "";
        const availabilityParam = typeof req.query.availability === "string"
            ? req.query.availability.trim()
            : "";
        const sortParam = typeof req.query.sort === "string" ? req.query.sort.trim() : "default";
        const minPriceRaw = req.query.minPrice !== undefined && req.query.minPrice !== ""
            ? Number(req.query.minPrice)
            : undefined;
        const maxPriceRaw = req.query.maxPrice !== undefined && req.query.maxPrice !== ""
            ? Number(req.query.maxPrice)
            : undefined;
        let parsedAttributes = {};
        if (typeof req.query.attributes === "string" &&
            req.query.attributes.trim()) {
            try {
                const raw = JSON.parse(req.query.attributes);
                if (raw && typeof raw === "object" && !Array.isArray(raw)) {
                    for (const [key, val] of Object.entries(raw)) {
                        if (Array.isArray(val)) {
                            const cleaned = val
                                .map((v) => String(v).trim())
                                .filter(Boolean);
                            if (cleaned.length > 0) {
                                parsedAttributes[key.trim()] = cleaned;
                            }
                        }
                    }
                }
            }
            catch {
                // Ignore malformed attributes JSON
            }
        }
        const facetsMatch = {};
        if (status)
            facetsMatch.status = status;
        if (visibility) {
            const visibilityValues = visibility
                .split(",")
                .map((v) => v.trim())
                .filter(Boolean);
            facetsMatch.visibility =
                visibilityValues.length > 1
                    ? { $in: visibilityValues }
                    : visibilityValues[0];
        }
        if (category)
            facetsMatch.category = category;
        if (categorySlug) {
            const catDoc = await Category.findOne({ slug: categorySlug })
                .select("_id name slug")
                .lean();
            if (!catDoc) {
                res.status(200).json({
                    products: [],
                    pagination: {
                        page,
                        limit,
                        totalProducts: 0,
                        totalPages: 1,
                        from: 0,
                        to: 0,
                        hasNextPage: false,
                        hasPrevPage: false,
                    },
                    facets: { maxPrice: 0 },
                });
                return;
            }
            facetsMatch.$or = [
                { categoryId: catDoc._id },
                { subcategoryId: catDoc._id },
                { category: catDoc.name },
            ];
        }
        const baseMatch = { ...facetsMatch };
        if (categoriesParam && !categorySlug) {
            const catSlugs = categoriesParam
                .split(",")
                .map((s) => s.trim().toLowerCase())
                .filter(Boolean);
            if (catSlugs.length > 0) {
                const matchedCats = await Category.find({ slug: { $in: catSlugs } })
                    .select("_id name")
                    .lean();
                const catIds = matchedCats.map((c) => c._id);
                const catNames = matchedCats.map((c) => c.name);
                if (catIds.length > 0 || catNames.length > 0) {
                    const catFilter = {
                        $or: [
                            ...(catIds.length > 0
                                ? [
                                    { categoryId: { $in: catIds } },
                                    { subcategoryId: { $in: catIds } },
                                ]
                                : []),
                            ...(catNames.length > 0 ? [{ category: { $in: catNames } }] : []),
                        ],
                    };
                    if (baseMatch.$or) {
                        baseMatch.$and = [{ $or: baseMatch.$or }, catFilter];
                        delete baseMatch.$or;
                    }
                    else {
                        baseMatch.$or = catFilter.$or;
                    }
                }
            }
        }
        const attrEntries = Object.entries(parsedAttributes);
        if (attrEntries.length > 0) {
            const attrConditions = attrEntries.map(([attrName, values]) => ({
                variantOptions: {
                    $elemMatch: {
                        name: attrName,
                        $or: [
                            { values: { $in: values } },
                            { "terms.label": { $in: values } },
                        ],
                    },
                },
            }));
            baseMatch.$and = [
                ...(baseMatch.$and || []),
                ...attrConditions,
            ];
        }
        const baseMatchWithoutSearch = {
            ...baseMatch,
            ...(Array.isArray(baseMatch.$and) ? { $and: [...baseMatch.$and] } : {}),
        };
        if (search) {
            const escapedSearch = escapeRegex(search);
            const searchOr = [
                { title: { $regex: escapedSearch, $options: "i" } },
                { slug: { $regex: escapedSearch, $options: "i" } },
                { sku: { $regex: escapedSearch, $options: "i" } },
                { category: { $regex: escapedSearch, $options: "i" } },
                { tags: { $regex: escapedSearch, $options: "i" } },
            ];
            if (baseMatch.$or) {
                baseMatch.$and = [
                    ...(baseMatch.$and || []),
                    { $or: baseMatch.$or },
                    { $or: searchOr },
                ];
                delete baseMatch.$or;
            }
            else {
                baseMatch.$or = searchOr;
            }
        }
        const now = new Date();
        const saleActiveExpr = {
            $and: [
                {
                    $or: [
                        { $eq: [{ $ifNull: ["$saleStartDate", null] }, null] },
                        { $lte: ["$saleStartDate", now] },
                    ],
                },
                {
                    $or: [
                        { $eq: [{ $ifNull: ["$saleEndDate", null] }, null] },
                        { $gte: ["$saleEndDate", now] },
                    ],
                },
            ],
        };
        const activeVariantsExpr = {
            $filter: {
                input: { $ifNull: ["$variants", []] },
                as: "v",
                cond: { $ne: ["$$v.isActive", false] },
            },
        };
        const simpleEffectivePriceExpr = {
            $cond: [
                {
                    $and: [
                        saleActiveExpr,
                        { $ne: [{ $ifNull: ["$salePrice", null] }, null] },
                        { $lt: ["$salePrice", "$regularPrice"] },
                    ],
                },
                "$salePrice",
                "$regularPrice",
            ],
        };
        const computedPriceExpr = {
            $let: {
                vars: { activeVars: activeVariantsExpr },
                in: {
                    $cond: [
                        {
                            $and: [
                                { $eq: ["$hasVariants", true] },
                                { $gt: [{ $size: "$$activeVars" }, 0] },
                            ],
                        },
                        {
                            $min: {
                                $map: {
                                    input: "$$activeVars",
                                    as: "v",
                                    in: {
                                        $cond: [
                                            {
                                                $and: [
                                                    saleActiveExpr,
                                                    { $ne: [{ $ifNull: ["$$v.salePrice", null] }, null] },
                                                    { $lt: ["$$v.salePrice", "$$v.regularPrice"] },
                                                ],
                                            },
                                            "$$v.salePrice",
                                            "$$v.regularPrice",
                                        ],
                                    },
                                },
                            },
                        },
                        simpleEffectivePriceExpr,
                    ],
                },
            },
        };
        const isInStockExpr = {
            $cond: [
                {
                    $or: [
                        { $eq: ["$trackQuantity", false] },
                        { $eq: ["$allowBackorder", true] },
                    ],
                },
                true,
                {
                    $cond: [
                        { $eq: ["$hasVariants", true] },
                        {
                            $gt: [
                                {
                                    $size: {
                                        $filter: {
                                            input: activeVariantsExpr,
                                            as: "v",
                                            cond: {
                                                $or: [
                                                    { $eq: [{ $ifNull: ["$$v.stock", null] }, null] },
                                                    { $gt: ["$$v.stock", 0] },
                                                ],
                                            },
                                        },
                                    },
                                },
                                0,
                            ],
                        },
                        { $gt: [{ $ifNull: ["$stock", 0] }, 0] },
                    ],
                },
            ],
        };
        const computedMatch = {};
        if ((minPriceRaw !== undefined && !Number.isNaN(minPriceRaw)) ||
            (maxPriceRaw !== undefined && !Number.isNaN(maxPriceRaw))) {
            const priceCond = {};
            if (minPriceRaw !== undefined && !Number.isNaN(minPriceRaw)) {
                priceCond.$gte = minPriceRaw;
            }
            if (maxPriceRaw !== undefined && !Number.isNaN(maxPriceRaw)) {
                priceCond.$lte = maxPriceRaw;
            }
            computedMatch.computedPrice = priceCond;
        }
        if (availabilityParam) {
            const availValues = availabilityParam
                .split(",")
                .map((v) => v.trim())
                .filter(Boolean);
            const wantsIn = availValues.includes("in_stock");
            const wantsOut = availValues.includes("out_of_stock");
            if (wantsIn && !wantsOut) {
                computedMatch.isInStock = true;
            }
            else if (wantsOut && !wantsIn) {
                computedMatch.isInStock = false;
            }
        }
        let sortStage = { createdAt: -1 };
        if (sortParam === "price_asc") {
            sortStage = { computedPrice: 1, createdAt: -1 };
        }
        else if (sortParam === "price_desc") {
            sortStage = { computedPrice: -1, createdAt: -1 };
        }
        else if (sortParam === "title_asc") {
            sortStage = { title: 1, createdAt: -1 };
        }
        const skip = (page - 1) * limit;
        const [facetAgg, mainAgg] = await Promise.all([
            Product.aggregate([
                { $match: facetsMatch },
                { $addFields: { computedPrice: computedPriceExpr } },
                { $group: { _id: null, maxPrice: { $max: "$computedPrice" } } },
            ]),
            Product.aggregate([
                { $match: baseMatch },
                {
                    $addFields: {
                        computedPrice: computedPriceExpr,
                        isInStock: isInStockExpr,
                    },
                },
                ...(Object.keys(computedMatch).length > 0
                    ? [{ $match: computedMatch }]
                    : []),
                {
                    $facet: {
                        totalCount: [{ $count: "count" }],
                        items: [
                            { $sort: sortStage },
                            { $skip: skip },
                            { $limit: limit },
                            {
                                $lookup: {
                                    from: "categories",
                                    localField: "categoryId",
                                    foreignField: "_id",
                                    as: "_categoryDoc",
                                },
                            },
                        ],
                    },
                },
            ]),
        ]);
        const maxPrice = Math.ceil(Number(facetAgg?.[0]?.maxPrice ?? 0));
        let totalProducts = Number(mainAgg?.[0]?.totalCount?.[0]?.count ?? 0);
        let rawProducts = mainAgg?.[0]?.items ?? [];
        // Fuzzy fallback via Fuse.js when strict regex search yields no results
        if (search && totalProducts === 0) {
            const candidates = await Product.aggregate([
                { $match: baseMatchWithoutSearch },
                {
                    $addFields: {
                        computedPrice: computedPriceExpr,
                        isInStock: isInStockExpr,
                    },
                },
                ...(Object.keys(computedMatch).length > 0
                    ? [{ $match: computedMatch }]
                    : []),
                {
                    $lookup: {
                        from: "categories",
                        localField: "categoryId",
                        foreignField: "_id",
                        as: "_categoryDoc",
                    },
                },
                { $limit: 500 },
            ]);
            const fuse = new Fuse(candidates, {
                keys: [
                    { name: "title", weight: 0.45 },
                    { name: "tags", weight: 0.25 },
                    { name: "category", weight: 0.15 },
                    { name: "sku", weight: 0.1 },
                    { name: "slug", weight: 0.05 },
                ],
                threshold: 0.4,
                ignoreLocation: true,
                minMatchCharLength: 2,
            });
            const fuzzyMatches = fuse.search(search).map((result) => result.item);
            totalProducts = fuzzyMatches.length;
            rawProducts = fuzzyMatches.slice(skip, skip + limit);
        }
        const totalPages = Math.max(Math.ceil(totalProducts / limit), 1);
        const products = rawProducts.map((product) => {
            const catDoc = Array.isArray(product._categoryDoc)
                ? product._categoryDoc[0]
                : null;
            const { _categoryDoc, computedPrice, isInStock, ...rest } = product;
            return {
                ...rest,
                categoryId: catDoc?._id ? String(catDoc._id) : product.categoryId,
                categorySlug: catDoc?.slug ?? "",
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
            facets: {
                maxPrice,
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

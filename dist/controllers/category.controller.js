import mongoose from "mongoose";
import { Category } from "../models/Category.js";
import { Product } from "../models/Product.js";
const toSlug = (value) => value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
const isValidObjectId = (value) => typeof value === "string" && mongoose.Types.ObjectId.isValid(value);
export const getAllCategories = async (req, res, next) => {
    try {
        const activeOnly = req.query.activeOnly === "true";
        const includeCounts = req.query.includeCounts !== "false";
        const filter = {};
        if (activeOnly) {
            filter.isActive = true;
        }
        const categories = await Category.find(filter)
            .sort({ sortOrder: 1, name: 1, createdAt: 1 })
            .lean();
        if (!includeCounts) {
            res.status(200).json({ categories });
            return;
        }
        const [catCounts, subCounts] = await Promise.all([
            Product.aggregate([
                {
                    $group: {
                        _id: {
                            $ifNull: [
                                { $toString: "$categoryId" },
                                "$category",
                            ],
                        },
                        count: { $sum: 1 },
                    },
                },
            ]),
            Product.aggregate([
                {
                    $match: {
                        $or: [
                            { subcategoryId: { $exists: true, $ne: null } },
                            { subcategory: { $nin: ["", null] } },
                        ],
                    },
                },
                {
                    $group: {
                        _id: {
                            $ifNull: [
                                { $toString: "$subcategoryId" },
                                "$subcategory",
                            ],
                        },
                        count: { $sum: 1 },
                    },
                },
            ]),
        ]);
        const countMap = new Map();
        for (const item of [...catCounts, ...subCounts]) {
            if (item._id) {
                countMap.set(item._id, (countMap.get(item._id) || 0) + item.count);
            }
        }
        const enriched = categories.map((cat) => {
            const idKey = String(cat._id);
            const count = countMap.get(idKey) ?? countMap.get(cat.name) ?? 0;
            return {
                ...cat,
                productCount: count,
            };
        });
        res.status(200).json({ categories: enriched });
    }
    catch (error) {
        next(error);
    }
};
export const createCategory = async (req, res, next) => {
    try {
        const payload = req.body ?? {};
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        if (!name) {
            res.status(400).json({ message: "Category name is required" });
            return;
        }
        const slug = toSlug(typeof payload.slug === "string" && payload.slug.trim()
            ? payload.slug
            : name);
        if (!slug) {
            res.status(400).json({ message: "Valid category slug is required" });
            return;
        }
        const existing = await Category.findOne({ slug }).select("_id").lean();
        if (existing) {
            res
                .status(409)
                .json({ message: `Category with slug "${slug}" already exists` });
            return;
        }
        let parent = null;
        if (payload.parent) {
            if (!isValidObjectId(payload.parent)) {
                res.status(400).json({ message: "Invalid parent category ID" });
                return;
            }
            const parentDoc = await Category.findById(payload.parent)
                .select("_id parent")
                .lean();
            if (!parentDoc) {
                res.status(404).json({ message: "Parent category not found" });
                return;
            }
            parent = String(parentDoc._id);
        }
        const image = payload.image && typeof payload.image === "object"
            ? {
                url: typeof payload.image.url === "string"
                    ? payload.image.url.trim()
                    : "",
                publicId: typeof payload.image.publicId === "string"
                    ? payload.image.publicId.trim()
                    : "",
            }
            : { url: "", publicId: "" };
        const sortOrder = typeof payload.sortOrder === "number" && !Number.isNaN(payload.sortOrder)
            ? payload.sortOrder
            : Number(payload.sortOrder) || 0;
        const category = await Category.create({
            name,
            slug,
            parent,
            description: typeof payload.description === "string"
                ? payload.description.trim()
                : "",
            image,
            isActive: typeof payload.isActive === "boolean" ? payload.isActive : true,
            sortOrder,
            createdBy: req.dbUser?._id,
            updatedBy: req.dbUser?._id,
        });
        res.status(201).json({
            message: "Category created successfully",
            category,
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateCategory = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            res.status(400).json({ message: "Invalid category ID" });
            return;
        }
        const existing = await Category.findById(id).lean();
        if (!existing) {
            res.status(404).json({ message: "Category not found" });
            return;
        }
        const payload = req.body ?? {};
        const updateData = {
            updatedBy: req.dbUser?._id,
        };
        let nextName = existing.name;
        if (typeof payload.name === "string") {
            const trimmed = payload.name.trim();
            if (!trimmed) {
                res.status(400).json({ message: "Category name cannot be empty" });
                return;
            }
            nextName = trimmed;
            updateData.name = trimmed;
        }
        if (typeof payload.slug === "string" && payload.slug.trim()) {
            const slug = toSlug(payload.slug);
            if (!slug) {
                res.status(400).json({ message: "Valid category slug is required" });
                return;
            }
            const conflict = await Category.findOne({ slug, _id: { $ne: id } })
                .select("_id")
                .lean();
            if (conflict) {
                res
                    .status(409)
                    .json({ message: `Category with slug "${slug}" already exists` });
                return;
            }
            updateData.slug = slug;
        }
        else if (typeof payload.name === "string" && payload.slug === undefined) {
            const slug = toSlug(nextName);
            if (slug) {
                const conflict = await Category.findOne({ slug, _id: { $ne: id } })
                    .select("_id")
                    .lean();
                if (!conflict) {
                    updateData.slug = slug;
                }
            }
        }
        if ("parent" in payload) {
            if (!payload.parent) {
                updateData.parent = null;
            }
            else {
                if (!isValidObjectId(payload.parent)) {
                    res.status(400).json({ message: "Invalid parent category ID" });
                    return;
                }
                if (payload.parent === id) {
                    res
                        .status(400)
                        .json({ message: "A category cannot be its own parent" });
                    return;
                }
                // Prevent circular hierarchy by walking up from target parent
                let cursor = payload.parent;
                const visited = new Set([id]);
                while (cursor) {
                    if (visited.has(cursor)) {
                        res.status(400).json({
                            message: "Circular parent relationship is not allowed",
                        });
                        return;
                    }
                    visited.add(cursor);
                    const ancestor = await Category.findById(cursor).select("parent").lean();
                    if (!ancestor) {
                        res.status(404).json({ message: "Parent category not found" });
                        return;
                    }
                    cursor = ancestor.parent ? String(ancestor.parent) : null;
                }
                updateData.parent = payload.parent;
            }
        }
        if (typeof payload.description === "string") {
            updateData.description = payload.description.trim();
        }
        if (payload.image && typeof payload.image === "object") {
            updateData.image = {
                url: typeof payload.image.url === "string" ? payload.image.url.trim() : "",
                publicId: typeof payload.image.publicId === "string"
                    ? payload.image.publicId.trim()
                    : "",
            };
        }
        if (typeof payload.isActive === "boolean") {
            updateData.isActive = payload.isActive;
        }
        if (payload.sortOrder !== undefined) {
            const sortOrder = Number(payload.sortOrder);
            if (!Number.isNaN(sortOrder)) {
                updateData.sortOrder = sortOrder;
            }
        }
        const updated = await Category.findByIdAndUpdate(id, updateData, {
            new: true,
            runValidators: true,
        });
        if (!updated) {
            res.status(404).json({ message: "Category not found" });
            return;
        }
        // Keep linked products' category / subcategory strings in sync when renamed
        if (existing.name !== updated.name) {
            await Promise.all([
                Product.updateMany({ $or: [{ categoryId: updated._id }, { category: existing.name }] }, { $set: { category: updated.name, categoryId: updated._id } }),
                Product.updateMany({
                    $or: [
                        { subcategoryId: updated._id },
                        { subcategory: existing.name },
                    ],
                }, { $set: { subcategory: updated.name, subcategoryId: updated._id } }),
            ]);
        }
        res.status(200).json({
            message: "Category updated successfully",
            category: updated,
        });
    }
    catch (error) {
        next(error);
    }
};
export const deleteCategory = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!isValidObjectId(id)) {
            res.status(400).json({ message: "Invalid category ID" });
            return;
        }
        const existing = await Category.findById(id).lean();
        if (!existing) {
            res.status(404).json({ message: "Category not found" });
            return;
        }
        const hasChildren = await Category.exists({ parent: id });
        if (hasChildren) {
            res.status(409).json({
                message: "Cannot delete a category that has subcategories. Delete or reassign subcategories first.",
            });
            return;
        }
        const hasProducts = await Product.exists({
            $or: [
                { categoryId: id },
                { subcategoryId: id },
                { category: existing.name },
                { subcategory: existing.name },
            ],
        });
        if (hasProducts) {
            res.status(409).json({
                message: "Cannot delete this category because products are currently assigned to it.",
            });
            return;
        }
        await Category.findByIdAndDelete(id);
        res.status(200).json({ message: "Category deleted successfully" });
    }
    catch (error) {
        next(error);
    }
};

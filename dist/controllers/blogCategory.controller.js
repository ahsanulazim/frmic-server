import mongoose from "mongoose";
import { BlogCategory } from "../models/BlogCategory.js";
import { Blog } from "../models/Blog.js";
const toSlug = (value) => value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
const generateUniqueSlug = async (baseSlug, excludeId) => {
    const cleanBase = baseSlug || `category-${Date.now()}`;
    let candidate = cleanBase;
    let counter = 1;
    while (true) {
        const existing = await BlogCategory.findOne({
            slug: candidate,
            ...(excludeId ? { _id: { $ne: excludeId } } : {}),
        })
            .select("_id")
            .lean();
        if (!existing)
            return candidate;
        candidate = `${cleanBase}-${counter}`;
        counter += 1;
    }
};
export const getAllBlogCategories = async (req, res, next) => {
    try {
        const activeOnly = req.query.activeOnly === "true";
        const filter = {};
        if (activeOnly) {
            filter.isActive = true;
        }
        const categories = await BlogCategory.find(filter)
            .sort({ name: 1, createdAt: 1 })
            .lean();
        const counts = await Blog.aggregate([
            { $match: { category: { $ne: null } } },
            { $group: { _id: "$category", count: { $sum: 1 } } },
        ]);
        const countMap = new Map();
        for (const item of counts) {
            if (item._id) {
                countMap.set(String(item._id), item.count);
            }
        }
        const enriched = categories.map((cat) => ({
            ...cat,
            blogCount: countMap.get(String(cat._id)) ?? 0,
        }));
        res.status(200).json({ categories: enriched });
    }
    catch (error) {
        next(error);
    }
};
export const createBlogCategory = async (req, res, next) => {
    try {
        const payload = req.body ?? {};
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        if (!name) {
            res.status(400).json({ message: "Category name is required" });
            return;
        }
        const rawSlug = typeof payload.slug === "string" && payload.slug.trim()
            ? payload.slug
            : name;
        const slug = await generateUniqueSlug(toSlug(rawSlug));
        const category = await BlogCategory.create({
            name,
            slug,
            description: typeof payload.description === "string"
                ? payload.description.trim()
                : "",
            isActive: typeof payload.isActive === "boolean" ? payload.isActive : true,
            createdBy: req.dbUser?._id,
            updatedBy: req.dbUser?._id,
        });
        res.status(201).json({
            message: "Blog category created successfully",
            category: { ...category.toObject(), blogCount: 0 },
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateBlogCategory = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid category ID" });
            return;
        }
        const category = await BlogCategory.findById(id);
        if (!category) {
            res.status(404).json({ message: "Blog category not found" });
            return;
        }
        const payload = req.body ?? {};
        if (typeof payload.name === "string") {
            const name = payload.name.trim();
            if (!name) {
                res.status(400).json({ message: "Category name cannot be empty" });
                return;
            }
            category.name = name;
        }
        if (typeof payload.slug === "string" && payload.slug.trim()) {
            category.slug = await generateUniqueSlug(toSlug(payload.slug), id);
        }
        if (typeof payload.description === "string") {
            category.description = payload.description.trim();
        }
        if (typeof payload.isActive === "boolean") {
            category.isActive = payload.isActive;
        }
        if (req.dbUser?._id) {
            category.updatedBy = new mongoose.Types.ObjectId(req.dbUser._id);
        }
        await category.save();
        const blogCount = await Blog.countDocuments({ category: category._id });
        res.status(200).json({
            message: "Blog category updated successfully",
            category: { ...category.toObject(), blogCount },
        });
    }
    catch (error) {
        next(error);
    }
};
export const deleteBlogCategory = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid category ID" });
            return;
        }
        const blogCount = await Blog.countDocuments({ category: id });
        if (blogCount > 0) {
            res.status(400).json({
                message: `Cannot delete category because ${blogCount} blog post(s) use it. Reassign those posts first.`,
            });
            return;
        }
        const deleted = await BlogCategory.findByIdAndDelete(id);
        if (!deleted) {
            res.status(404).json({ message: "Blog category not found" });
            return;
        }
        res.status(200).json({ message: "Blog category deleted successfully" });
    }
    catch (error) {
        next(error);
    }
};

import mongoose from "mongoose";
import { Blog } from "../models/Blog.js";
import { BlogCategory } from "../models/BlogCategory.js";
import { getCloudinary } from "../lib/cloudinary.js";
const toSlug = (value) => value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
const generateUniqueSlug = async (baseSlug, excludeId) => {
    const cleanBase = baseSlug || `blog-${Date.now()}`;
    let candidate = cleanBase;
    let counter = 1;
    while (true) {
        const existing = await Blog.findOne({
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
const sanitizeHtml = (html) => {
    return html
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
        .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
        .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/javascript:/gi, "");
};
const calculateReadingTime = (html) => {
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    if (!text)
        return 1;
    const words = text.split(" ").filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 200));
};
const normalizeTags = (tags) => {
    if (!Array.isArray(tags))
        return [];
    const seen = new Set();
    const result = [];
    for (const tag of tags) {
        if (typeof tag !== "string")
            continue;
        const trimmed = tag.trim();
        if (!trimmed)
            continue;
        const key = trimmed.toLowerCase();
        if (!seen.has(key)) {
            seen.add(key);
            result.push(trimmed);
        }
    }
    return result;
};
export const getAdminBlogs = async (req, res, next) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const status = typeof req.query.status === "string" ? req.query.status.trim() : "all";
        const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
        const filter = {};
        if (status === "draft" || status === "published") {
            filter.status = status;
        }
        if (category && mongoose.Types.ObjectId.isValid(category)) {
            filter.category = new mongoose.Types.ObjectId(category);
        }
        if (search) {
            filter.$or = [
                { title: { $regex: search, $options: "i" } },
                { slug: { $regex: search, $options: "i" } },
                { excerpt: { $regex: search, $options: "i" } },
                { tags: { $regex: search, $options: "i" } },
            ];
        }
        const skip = (page - 1) * limit;
        const [blogs, total, statusCounts] = await Promise.all([
            Blog.find(filter)
                .populate("category", "name slug")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Blog.countDocuments(filter),
            Blog.aggregate([
                { $group: { _id: "$status", count: { $sum: 1 } } },
            ]),
        ]);
        const counts = { all: 0, published: 0, draft: 0 };
        for (const item of statusCounts) {
            if (item._id === "published")
                counts.published = item.count;
            if (item._id === "draft")
                counts.draft = item.count;
            counts.all += item.count;
        }
        res.status(200).json({
            blogs,
            counts,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const getAdminBlogById = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid blog ID" });
            return;
        }
        const blog = await Blog.findById(id)
            .populate("category", "name slug")
            .lean();
        if (!blog) {
            res.status(404).json({ message: "Blog not found" });
            return;
        }
        res.status(200).json({ blog });
    }
    catch (error) {
        next(error);
    }
};
export const createBlog = async (req, res, next) => {
    try {
        const payload = req.body ?? {};
        const title = typeof payload.title === "string" ? payload.title.trim() : "";
        if (!title) {
            res.status(400).json({ message: "Blog title is required" });
            return;
        }
        const rawSlug = typeof payload.slug === "string" && payload.slug.trim()
            ? payload.slug
            : title;
        const slug = await generateUniqueSlug(toSlug(rawSlug));
        let categoryId = null;
        if (typeof payload.category === "string" &&
            mongoose.Types.ObjectId.isValid(payload.category)) {
            const exists = await BlogCategory.exists({ _id: payload.category });
            if (!exists) {
                res.status(400).json({ message: "Selected blog category not found" });
                return;
            }
            categoryId = new mongoose.Types.ObjectId(payload.category);
        }
        const content = typeof payload.content === "string" ? sanitizeHtml(payload.content) : "";
        const status = payload.status === "published" ? "published" : "draft";
        const authorName = typeof payload.authorName === "string" && payload.authorName.trim()
            ? payload.authorName.trim()
            : req.dbUser?.name || "Framic Team";
        const blog = await Blog.create({
            title,
            slug,
            excerpt: typeof payload.excerpt === "string" ? payload.excerpt.trim() : "",
            content,
            coverImage: {
                url: typeof payload.coverImage?.url === "string"
                    ? payload.coverImage.url.trim()
                    : "",
                publicId: typeof payload.coverImage?.publicId === "string"
                    ? payload.coverImage.publicId.trim()
                    : "",
            },
            category: categoryId,
            tags: normalizeTags(payload.tags),
            status,
            isFeatured: Boolean(payload.isFeatured),
            author: {
                userId: req.dbUser?._id
                    ? new mongoose.Types.ObjectId(req.dbUser._id)
                    : undefined,
                name: authorName,
            },
            readingTime: calculateReadingTime(content),
            seo: {
                metaTitle: typeof payload.seo?.metaTitle === "string"
                    ? payload.seo.metaTitle.trim()
                    : "",
                metaDescription: typeof payload.seo?.metaDescription === "string"
                    ? payload.seo.metaDescription.trim()
                    : "",
            },
            publishedAt: status === "published" ? new Date() : null,
            updatedBy: req.dbUser?._id
                ? new mongoose.Types.ObjectId(req.dbUser._id)
                : undefined,
        });
        const populated = await Blog.findById(blog._id)
            .populate("category", "name slug")
            .lean();
        res.status(201).json({
            message: "Blog created successfully",
            blog: populated,
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateBlog = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid blog ID" });
            return;
        }
        const blog = await Blog.findById(id);
        if (!blog) {
            res.status(404).json({ message: "Blog not found" });
            return;
        }
        const payload = req.body ?? {};
        if (typeof payload.title === "string") {
            const title = payload.title.trim();
            if (!title) {
                res.status(400).json({ message: "Blog title cannot be empty" });
                return;
            }
            blog.title = title;
        }
        if (typeof payload.slug === "string" && payload.slug.trim()) {
            blog.slug = await generateUniqueSlug(toSlug(payload.slug), id);
        }
        if (typeof payload.excerpt === "string") {
            blog.excerpt = payload.excerpt.trim();
        }
        if (typeof payload.content === "string") {
            blog.content = sanitizeHtml(payload.content);
            blog.readingTime = calculateReadingTime(blog.content);
        }
        if (payload.coverImage && typeof payload.coverImage === "object") {
            blog.coverImage = {
                url: typeof payload.coverImage.url === "string"
                    ? payload.coverImage.url.trim()
                    : "",
                publicId: typeof payload.coverImage.publicId === "string"
                    ? payload.coverImage.publicId.trim()
                    : "",
            };
        }
        if (payload.category !== undefined) {
            if (!payload.category) {
                blog.category = null;
            }
            else if (typeof payload.category === "string" &&
                mongoose.Types.ObjectId.isValid(payload.category)) {
                const exists = await BlogCategory.exists({ _id: payload.category });
                if (!exists) {
                    res.status(400).json({ message: "Selected blog category not found" });
                    return;
                }
                blog.category = new mongoose.Types.ObjectId(payload.category);
            }
        }
        if (Array.isArray(payload.tags)) {
            blog.tags = normalizeTags(payload.tags);
        }
        if (typeof payload.isFeatured === "boolean") {
            blog.isFeatured = payload.isFeatured;
        }
        if (typeof payload.authorName === "string" && payload.authorName.trim()) {
            blog.author = {
                userId: blog.author?.userId,
                name: payload.authorName.trim(),
            };
        }
        if (payload.seo && typeof payload.seo === "object") {
            blog.seo = {
                metaTitle: typeof payload.seo.metaTitle === "string"
                    ? payload.seo.metaTitle.trim()
                    : blog.seo?.metaTitle || "",
                metaDescription: typeof payload.seo.metaDescription === "string"
                    ? payload.seo.metaDescription.trim()
                    : blog.seo?.metaDescription || "",
            };
        }
        if (payload.status === "published" || payload.status === "draft") {
            const wasPublished = blog.status === "published";
            blog.status = payload.status;
            if (payload.status === "published" && !wasPublished && !blog.publishedAt) {
                blog.publishedAt = new Date();
            }
        }
        if (req.dbUser?._id) {
            blog.updatedBy = new mongoose.Types.ObjectId(req.dbUser._id);
        }
        await blog.save();
        const populated = await Blog.findById(blog._id)
            .populate("category", "name slug")
            .lean();
        res.status(200).json({
            message: "Blog updated successfully",
            blog: populated,
        });
    }
    catch (error) {
        next(error);
    }
};
export const deleteBlog = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid blog ID" });
            return;
        }
        const blog = await Blog.findByIdAndDelete(id);
        if (!blog) {
            res.status(404).json({ message: "Blog not found" });
            return;
        }
        const publicId = blog.coverImage?.publicId;
        if (publicId) {
            try {
                const cloudinary = getCloudinary();
                await cloudinary.uploader.destroy(publicId);
            }
            catch {
                // Non-blocking cleanup
            }
        }
        res.status(200).json({ message: "Blog deleted successfully" });
    }
    catch (error) {
        next(error);
    }
};
export const getPublicBlogs = async (req, res, next) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 6));
        const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
        const categoryParam = typeof req.query.category === "string" ? req.query.category.trim() : "";
        const filter = { status: "published" };
        if (categoryParam) {
            if (mongoose.Types.ObjectId.isValid(categoryParam)) {
                filter.category = new mongoose.Types.ObjectId(categoryParam);
            }
            else {
                const cat = await BlogCategory.findOne({
                    slug: categoryParam.toLowerCase(),
                    isActive: true,
                })
                    .select("_id")
                    .lean();
                if (!cat) {
                    res.status(200).json({
                        blogs: [],
                        pagination: { page, limit, total: 0, totalPages: 1 },
                    });
                    return;
                }
                filter.category = cat._id;
            }
        }
        if (search) {
            filter.$or = [
                { title: { $regex: search, $options: "i" } },
                { excerpt: { $regex: search, $options: "i" } },
                { tags: { $regex: search, $options: "i" } },
            ];
        }
        const skip = (page - 1) * limit;
        const [blogs, total] = await Promise.all([
            Blog.find(filter)
                .select("-content")
                .populate("category", "name slug")
                .sort({ isFeatured: -1, publishedAt: -1, createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            Blog.countDocuments(filter),
        ]);
        res.status(200).json({
            blogs,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.max(1, Math.ceil(total / limit)),
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const getPublicBlogBySlug = async (req, res, next) => {
    try {
        const slug = String(req.params.slug || "")
            .trim()
            .toLowerCase();
        if (!slug) {
            res.status(400).json({ message: "Blog slug is required" });
            return;
        }
        const blog = await Blog.findOne({ slug, status: "published" })
            .populate("category", "name slug")
            .lean();
        if (!blog) {
            res.status(404).json({ message: "Blog not found" });
            return;
        }
        const relatedFilter = {
            status: "published",
            _id: { $ne: blog._id },
        };
        if (blog.category && typeof blog.category === "object" && "_id" in blog.category) {
            relatedFilter.category = blog.category._id;
        }
        let relatedBlogs = await Blog.find(relatedFilter)
            .select("-content")
            .populate("category", "name slug")
            .sort({ publishedAt: -1, createdAt: -1 })
            .limit(3)
            .lean();
        if (relatedBlogs.length < 3) {
            const existingIds = [blog._id, ...relatedBlogs.map((b) => b._id)];
            const fallbackBlogs = await Blog.find({
                status: "published",
                _id: { $nin: existingIds },
            })
                .select("-content")
                .populate("category", "name slug")
                .sort({ publishedAt: -1, createdAt: -1 })
                .limit(3 - relatedBlogs.length)
                .lean();
            relatedBlogs = [...relatedBlogs, ...fallbackBlogs];
        }
        res.status(200).json({ blog, relatedBlogs });
    }
    catch (error) {
        next(error);
    }
};

import type { NextFunction, Request, Response } from "express";
import { Product } from "../models/Product.ts";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.ts";

const normalizeSlug = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

export const checkSlugAvailability = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const rawSlug = typeof req.query.slug === "string" ? req.query.slug : "";
    const excludeId =
      typeof req.query.excludeId === "string" ? req.query.excludeId.trim() : "";

    const slug = normalizeSlug(rawSlug);
    if (!slug) {
      res.status(400).json({ available: false, message: "Slug is required" });
      return;
    }

    const query: Record<string, unknown> = { slug };
    if (excludeId) {
      query._id = { $ne: excludeId };
    }

    const existing = await Product.findOne(query).select("_id").lean();
    res.status(200).json({
      slug,
      available: !existing,
    });
  } catch (error) {
    next(error);
  }
};

export const createProduct = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const payload = req.body ?? {};
    const title = typeof payload.title === "string" ? payload.title.trim() : "";
    const category =
      typeof payload.category === "string" ? payload.category.trim() : "";

    if (!title) {
      res.status(400).json({ message: "Product title is required" });
      return;
    }

    if (!category) {
      res.status(400).json({ message: "Product category is required" });
      return;
    }

    const slug = normalizeSlug(
      typeof payload.slug === "string" && payload.slug.trim()
        ? payload.slug
        : title,
    );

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

    if (
      payload.salePrice !== undefined &&
      payload.salePrice !== null &&
      payload.salePrice !== ""
    ) {
      const salePrice = Number(payload.salePrice);
      if (Number.isNaN(salePrice) || salePrice < 0 || salePrice > regularPrice) {
        res.status(400).json({
          message: "Sale price must be between 0 and regular price",
        });
        return;
      }
    }

    const sku =
      typeof payload.sku === "string" && payload.sku.trim()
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

    const product = await Product.create({
      ...payload,
      title,
      slug,
      category,
      sku,
      regularPrice,
      publishedAt:
        payload.status === "published" && !payload.publishedAt
          ? new Date()
          : payload.publishedAt,
      createdBy: req.dbUser?._id,
      updatedBy: req.dbUser?._id,
    });

    res.status(201).json({
      message: "Product created successfully",
      product,
    });
  } catch (error: any) {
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

export const getAllProducts = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 100);
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";
    const status =
      typeof req.query.status === "string" ? req.query.status.trim() : "";
    const category =
      typeof req.query.category === "string" ? req.query.category.trim() : "";

    const filter: Record<string, unknown> = {};
    if (status) filter.status = status;
    if (category) filter.category = category;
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

    const products = await Product.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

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
  } catch (error) {
    next(error);
  }
};

export const getProductById = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params;
    const product = await Product.findById(id).lean();
    if (!product) {
      res.status(404).json({ message: "Product not found" });
      return;
    }
    res.status(200).json({ product });
  } catch (error) {
    next(error);
  }
};

export const updateProduct = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params;
    const payload = req.body ?? {};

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

    const updated = await Product.findByIdAndUpdate(
      id,
      {
        ...payload,
        updatedBy: req.dbUser?._id,
      },
      { new: true, runValidators: true },
    );

    if (!updated) {
      res.status(404).json({ message: "Product not found" });
      return;
    }

    res.status(200).json({
      message: "Product updated successfully",
      product: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteProduct = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params;
    const deleted = await Product.findByIdAndDelete(id);
    if (!deleted) {
      res.status(404).json({ message: "Product not found" });
      return;
    }

    res.status(200).json({ message: "Product deleted successfully" });
  } catch (error) {
    next(error);
  }
};

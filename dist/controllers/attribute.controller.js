import { Attribute } from "../models/Attribute.js";
const toSlug = (value) => value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
export const getAllAttributes = async (_req, res, next) => {
    try {
        const attributes = await Attribute.find().sort({ createdAt: 1 }).lean();
        res.status(200).json({ attributes });
    }
    catch (error) {
        next(error);
    }
};
export const createAttribute = async (req, res, next) => {
    try {
        const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
        const type = req.body?.type || "text";
        const rawTerms = Array.isArray(req.body?.terms) ? req.body.terms : [];
        if (!name) {
            res.status(400).json({ message: "Attribute name is required" });
            return;
        }
        const slug = toSlug(req.body?.slug || name);
        if (!slug) {
            res.status(400).json({ message: "Valid attribute slug is required" });
            return;
        }
        const existing = await Attribute.findOne({ slug }).select("_id").lean();
        if (existing) {
            res
                .status(409)
                .json({ message: `Attribute "${name}" already exists` });
            return;
        }
        const terms = rawTerms
            .filter((t) => typeof t?.label === "string" && t.label.trim())
            .map((t) => ({
            label: t.label.trim(),
            slug: toSlug(t.slug || t.label),
            colorHex: typeof t.colorHex === "string" ? t.colorHex.trim() : "",
            imageUrl: typeof t.imageUrl === "string" ? t.imageUrl.trim() : "",
            publicId: typeof t.publicId === "string" ? t.publicId.trim() : "",
        }));
        const attribute = await Attribute.create({
            name,
            slug,
            type,
            terms,
            createdBy: req.dbUser?._id,
            updatedBy: req.dbUser?._id,
        });
        res.status(201).json({
            message: "Attribute created successfully",
            attribute,
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateAttribute = async (req, res, next) => {
    try {
        const { id } = req.params;
        const payload = req.body ?? {};
        const updateData = {
            updatedBy: req.dbUser?._id,
        };
        if (typeof payload.name === "string" && payload.name.trim()) {
            updateData.name = payload.name.trim();
            updateData.slug = toSlug(payload.slug || payload.name);
        }
        if (payload.type && ["text", "color", "image"].includes(payload.type)) {
            updateData.type = payload.type;
        }
        if (Array.isArray(payload.terms)) {
            updateData.terms = payload.terms
                .filter((t) => typeof t?.label === "string" && t.label.trim())
                .map((t) => ({
                label: t.label.trim(),
                slug: toSlug(t.slug || t.label),
                colorHex: typeof t.colorHex === "string" ? t.colorHex.trim() : "",
                imageUrl: typeof t.imageUrl === "string" ? t.imageUrl.trim() : "",
                publicId: typeof t.publicId === "string" ? t.publicId.trim() : "",
            }));
        }
        const updated = await Attribute.findByIdAndUpdate(id, updateData, {
            new: true,
            runValidators: true,
        });
        if (!updated) {
            res.status(404).json({ message: "Attribute not found" });
            return;
        }
        res.status(200).json({
            message: "Attribute updated successfully",
            attribute: updated,
        });
    }
    catch (error) {
        next(error);
    }
};
export const addAttributeTerm = async (req, res, next) => {
    try {
        const { id } = req.params;
        const label = typeof req.body?.label === "string" ? req.body.label.trim() : "";
        if (!label) {
            res.status(400).json({ message: "Term label is required" });
            return;
        }
        const attribute = await Attribute.findById(id);
        if (!attribute) {
            res.status(404).json({ message: "Attribute not found" });
            return;
        }
        const termSlug = toSlug(label);
        const exists = attribute.terms.some((t) => t.slug === termSlug || t.label.toLowerCase() === label.toLowerCase());
        if (exists) {
            res
                .status(409)
                .json({ message: `Term "${label}" already exists in ${attribute.name}` });
            return;
        }
        attribute.terms.push({
            label,
            slug: termSlug,
            colorHex: typeof req.body?.colorHex === "string" ? req.body.colorHex.trim() : "",
            imageUrl: typeof req.body?.imageUrl === "string" ? req.body.imageUrl.trim() : "",
            publicId: typeof req.body?.publicId === "string" ? req.body.publicId.trim() : "",
        });
        attribute.set("updatedBy", req.dbUser?._id);
        await attribute.save();
        res.status(201).json({
            message: "Term added successfully",
            attribute,
        });
    }
    catch (error) {
        next(error);
    }
};
export const deleteAttribute = async (req, res, next) => {
    try {
        const { id } = req.params;
        const deleted = await Attribute.findByIdAndDelete(id);
        if (!deleted) {
            res.status(404).json({ message: "Attribute not found" });
            return;
        }
        res.status(200).json({ message: "Attribute deleted successfully" });
    }
    catch (error) {
        next(error);
    }
};

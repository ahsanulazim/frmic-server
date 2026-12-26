import mongoose from "mongoose";
import { getOrCreateShippingSettings } from "../lib/shipping.js";
import { ShippingSettings } from "../models/ShippingSettings.js";
import { ShippingZone } from "../models/ShippingZone.js";
const normalizeDistricts = (districts) => {
    if (!Array.isArray(districts))
        return [];
    const seen = new Set();
    const result = [];
    for (const raw of districts) {
        if (typeof raw !== "string")
            continue;
        const trimmed = raw.trim();
        if (!trimmed)
            continue;
        const key = trimmed.toLowerCase();
        if (seen.has(key))
            continue;
        seen.add(key);
        result.push(trimmed);
    }
    return result;
};
const findConflictingDistricts = async (districts, excludeId) => {
    if (districts.length === 0)
        return [];
    const query = { isActive: true };
    if (excludeId && mongoose.Types.ObjectId.isValid(excludeId)) {
        query._id = { $ne: excludeId };
    }
    const activeZones = await ShippingZone.find(query).select("districts").lean();
    const occupied = new Set();
    for (const zone of activeZones) {
        for (const d of zone.districts || []) {
            occupied.add(d.trim().toLowerCase());
        }
    }
    return districts.filter((d) => occupied.has(d.toLowerCase()));
};
export const getPublicShippingConfig = async (_req, res, next) => {
    try {
        const [zones, settings] = await Promise.all([
            ShippingZone.find({ isActive: true })
                .sort({ sortOrder: 1, createdAt: 1 })
                .lean(),
            getOrCreateShippingSettings(),
        ]);
        res.status(200).json({ zones, settings });
    }
    catch (error) {
        next(error);
    }
};
export const getAdminShippingConfig = async (_req, res, next) => {
    try {
        const [zones, settings] = await Promise.all([
            ShippingZone.find().sort({ sortOrder: 1, createdAt: 1 }).lean(),
            getOrCreateShippingSettings(),
        ]);
        res.status(200).json({ zones, settings });
    }
    catch (error) {
        next(error);
    }
};
export const createShippingZone = async (req, res, next) => {
    try {
        const { name, districts, baseRate, baseWeightGrams = 1000, extraWeightStepGrams = 1000, extraWeightRate = 0, estimatedDays = "", isActive = true, sortOrder = 0, } = req.body;
        if (typeof name !== "string" || !name.trim()) {
            res.status(400).json({ message: "Zone name is required." });
            return;
        }
        const parsedBaseRate = Number(baseRate);
        if (!Number.isFinite(parsedBaseRate) || parsedBaseRate < 0) {
            res.status(400).json({ message: "Base rate must be 0 or greater." });
            return;
        }
        const parsedBaseWeight = Number(baseWeightGrams);
        if (!Number.isFinite(parsedBaseWeight) || parsedBaseWeight < 0) {
            res.status(400).json({ message: "Base weight must be 0 or greater." });
            return;
        }
        const parsedStepGrams = Number(extraWeightStepGrams);
        if (!Number.isFinite(parsedStepGrams) || parsedStepGrams < 1) {
            res
                .status(400)
                .json({ message: "Extra weight step must be at least 1 gram." });
            return;
        }
        const parsedExtraRate = Number(extraWeightRate);
        if (!Number.isFinite(parsedExtraRate) || parsedExtraRate < 0) {
            res
                .status(400)
                .json({ message: "Extra weight rate must be 0 or greater." });
            return;
        }
        const normalizedDistricts = normalizeDistricts(districts);
        if (normalizedDistricts.length === 0) {
            res
                .status(400)
                .json({ message: "Select at least one district for this zone." });
            return;
        }
        const activeFlag = Boolean(isActive);
        if (activeFlag) {
            const conflicts = await findConflictingDistricts(normalizedDistricts);
            if (conflicts.length > 0) {
                res.status(400).json({
                    message: `District(s) already assigned to another active zone: ${conflicts.join(", ")}`,
                });
                return;
            }
        }
        const zone = await ShippingZone.create({
            name: name.trim(),
            districts: normalizedDistricts,
            baseRate: parsedBaseRate,
            baseWeightGrams: parsedBaseWeight,
            extraWeightStepGrams: parsedStepGrams,
            extraWeightRate: parsedExtraRate,
            estimatedDays: typeof estimatedDays === "string" ? estimatedDays.trim() : "",
            isActive: activeFlag,
            sortOrder: Number.isFinite(Number(sortOrder)) ? Number(sortOrder) : 0,
        });
        res.status(201).json({
            message: "Shipping zone created successfully.",
            zone,
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateShippingZone = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid shipping zone ID." });
            return;
        }
        const existing = await ShippingZone.findById(id);
        if (!existing) {
            res.status(404).json({ message: "Shipping zone not found." });
            return;
        }
        const { name, districts, baseRate, baseWeightGrams, extraWeightStepGrams, extraWeightRate, estimatedDays, isActive, sortOrder, } = req.body;
        if (name !== undefined) {
            if (typeof name !== "string" || !name.trim()) {
                res.status(400).json({ message: "Zone name cannot be empty." });
                return;
            }
            existing.name = name.trim();
        }
        if (baseRate !== undefined) {
            const val = Number(baseRate);
            if (!Number.isFinite(val) || val < 0) {
                res.status(400).json({ message: "Base rate must be 0 or greater." });
                return;
            }
            existing.baseRate = val;
        }
        if (baseWeightGrams !== undefined) {
            const val = Number(baseWeightGrams);
            if (!Number.isFinite(val) || val < 0) {
                res.status(400).json({ message: "Base weight must be 0 or greater." });
                return;
            }
            existing.baseWeightGrams = val;
        }
        if (extraWeightStepGrams !== undefined) {
            const val = Number(extraWeightStepGrams);
            if (!Number.isFinite(val) || val < 1) {
                res
                    .status(400)
                    .json({ message: "Extra weight step must be at least 1 gram." });
                return;
            }
            existing.extraWeightStepGrams = val;
        }
        if (extraWeightRate !== undefined) {
            const val = Number(extraWeightRate);
            if (!Number.isFinite(val) || val < 0) {
                res
                    .status(400)
                    .json({ message: "Extra weight rate must be 0 or greater." });
                return;
            }
            existing.extraWeightRate = val;
        }
        if (estimatedDays !== undefined) {
            existing.estimatedDays =
                typeof estimatedDays === "string" ? estimatedDays.trim() : "";
        }
        if (sortOrder !== undefined && Number.isFinite(Number(sortOrder))) {
            existing.sortOrder = Number(sortOrder);
        }
        if (districts !== undefined) {
            const normalized = normalizeDistricts(districts);
            if (normalized.length === 0) {
                res
                    .status(400)
                    .json({ message: "Select at least one district for this zone." });
                return;
            }
            existing.districts = normalized;
        }
        if (isActive !== undefined) {
            existing.isActive = Boolean(isActive);
        }
        if (existing.isActive) {
            const conflicts = await findConflictingDistricts(existing.districts, id);
            if (conflicts.length > 0) {
                res.status(400).json({
                    message: `District(s) already assigned to another active zone: ${conflicts.join(", ")}`,
                });
                return;
            }
        }
        await existing.save();
        res.status(200).json({
            message: "Shipping zone updated successfully.",
            zone: existing,
        });
    }
    catch (error) {
        next(error);
    }
};
export const deleteShippingZone = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid shipping zone ID." });
            return;
        }
        const deleted = await ShippingZone.findByIdAndDelete(id);
        if (!deleted) {
            res.status(404).json({ message: "Shipping zone not found." });
            return;
        }
        res.status(200).json({ message: "Shipping zone deleted successfully." });
    }
    catch (error) {
        next(error);
    }
};
export const seedDefaultShippingZones = async (_req, res, next) => {
    try {
        const existingCount = await ShippingZone.countDocuments();
        if (existingCount > 0) {
            res.status(400).json({
                message: "Shipping zones already exist. Add or edit zones manually.",
            });
            return;
        }
        const zones = await ShippingZone.insertMany([
            {
                name: "Inside Dhaka",
                districts: ["Dhaka"],
                baseRate: 60,
                baseWeightGrams: 1000,
                extraWeightStepGrams: 1000,
                extraWeightRate: 20,
                estimatedDays: "1-2 days",
                isActive: true,
                sortOrder: 1,
            },
            {
                name: "Dhaka Sub-urban",
                districts: [
                    "Gazipur",
                    "Narayanganj",
                    "Munshiganj",
                    "Manikganj",
                    "Narsingdi",
                ],
                baseRate: 90,
                baseWeightGrams: 1000,
                extraWeightStepGrams: 1000,
                extraWeightRate: 20,
                estimatedDays: "2-3 days",
                isActive: true,
                sortOrder: 2,
            },
        ]);
        const settings = await getOrCreateShippingSettings();
        res.status(201).json({
            message: "Default Bangladesh shipping zones created.",
            zones,
            settings,
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateShippingSettings = async (req, res, next) => {
    try {
        const { defaultBaseRate, defaultBaseWeightGrams, defaultExtraWeightStepGrams, defaultExtraWeightRate, } = req.body;
        const parsedBaseRate = Number(defaultBaseRate);
        const parsedBaseWeight = Number(defaultBaseWeightGrams);
        const parsedStepGrams = Number(defaultExtraWeightStepGrams);
        const parsedExtraRate = Number(defaultExtraWeightRate);
        if (!Number.isFinite(parsedBaseRate) || parsedBaseRate < 0) {
            res
                .status(400)
                .json({ message: "Default base rate must be 0 or greater." });
            return;
        }
        if (!Number.isFinite(parsedBaseWeight) || parsedBaseWeight < 0) {
            res
                .status(400)
                .json({ message: "Default base weight must be 0 or greater." });
            return;
        }
        if (!Number.isFinite(parsedStepGrams) || parsedStepGrams < 1) {
            res.status(400).json({
                message: "Default extra weight step must be at least 1 gram.",
            });
            return;
        }
        if (!Number.isFinite(parsedExtraRate) || parsedExtraRate < 0) {
            res
                .status(400)
                .json({ message: "Default extra weight rate must be 0 or greater." });
            return;
        }
        const settings = await ShippingSettings.findOneAndUpdate({ key: "default" }, {
            $set: {
                defaultBaseRate: parsedBaseRate,
                defaultBaseWeightGrams: parsedBaseWeight,
                defaultExtraWeightStepGrams: parsedStepGrams,
                defaultExtraWeightRate: parsedExtraRate,
            },
        }, { upsert: true, new: true, runValidators: true }).lean();
        res.status(200).json({
            message: "Shipping settings updated successfully.",
            settings,
        });
    }
    catch (error) {
        next(error);
    }
};

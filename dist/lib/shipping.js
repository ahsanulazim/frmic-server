import { ShippingSettings } from "../models/ShippingSettings.js";
import { ShippingZone } from "../models/ShippingZone.js";
export const getOrCreateShippingSettings = async () => {
    let settings = await ShippingSettings.findOne({ key: "default" }).lean();
    if (!settings) {
        const created = await ShippingSettings.create({ key: "default" });
        settings = created.toObject();
    }
    return settings;
};
export const computeShippingFee = (params) => {
    const { district, items, zones, settings } = params;
    if (!items.length || items.every((item) => Boolean(item.freeShipping))) {
        return {
            shippingFee: 0,
            baseRate: 0,
            weightCharge: 0,
            chargeableWeightGrams: 0,
            isFreeShipping: true,
            matchedZoneName: null,
            estimatedDays: "",
        };
    }
    let chargeableWeightGrams = 0;
    for (const item of items) {
        if (item.freeShipping)
            continue;
        const weight = Math.max(0, Number(item.weightGrams) || 0);
        const qty = Math.max(1, Number(item.quantity) || 1);
        chargeableWeightGrams += weight * qty;
    }
    const normalizedDistrict = (district || "").trim().toLowerCase();
    const matchedZone = normalizedDistrict
        ? zones.find((zone) => zone.isActive !== false &&
            zone.districts.some((d) => d.trim().toLowerCase() === normalizedDistrict))
        : undefined;
    const baseRate = matchedZone
        ? matchedZone.baseRate
        : settings.defaultBaseRate;
    const baseWeightGrams = matchedZone
        ? matchedZone.baseWeightGrams
        : settings.defaultBaseWeightGrams;
    const extraWeightStepGrams = Math.max(1, matchedZone
        ? matchedZone.extraWeightStepGrams
        : settings.defaultExtraWeightStepGrams);
    const extraWeightRate = matchedZone
        ? matchedZone.extraWeightRate
        : settings.defaultExtraWeightRate;
    let weightCharge = 0;
    if (extraWeightRate > 0 && chargeableWeightGrams > baseWeightGrams) {
        const extraGrams = chargeableWeightGrams - baseWeightGrams;
        const steps = Math.ceil(extraGrams / extraWeightStepGrams);
        weightCharge = steps * extraWeightRate;
    }
    const shippingFee = Math.max(0, Math.round(baseRate + weightCharge));
    return {
        shippingFee,
        baseRate,
        weightCharge,
        chargeableWeightGrams,
        isFreeShipping: false,
        matchedZoneName: matchedZone?.name ?? null,
        estimatedDays: matchedZone?.estimatedDays ?? "",
    };
};
export const calculateOrderShippingFee = async (params) => {
    const [zones, settings] = await Promise.all([
        ShippingZone.find({ isActive: true })
            .sort({ sortOrder: 1, createdAt: 1 })
            .lean(),
        getOrCreateShippingSettings(),
    ]);
    return computeShippingFee({
        district: params.district,
        items: params.items,
        zones,
        settings,
    });
};

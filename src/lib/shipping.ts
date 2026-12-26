import { ShippingSettings } from "../models/ShippingSettings.ts";
import { ShippingZone } from "../models/ShippingZone.ts";

export interface ShippingCalculableItem {
  quantity: number;
  freeShipping?: boolean;
  weightGrams?: number;
}

export interface ShippingZoneRateConfig {
  name: string;
  districts: string[];
  baseRate: number;
  baseWeightGrams: number;
  extraWeightStepGrams: number;
  extraWeightRate: number;
  estimatedDays?: string;
  isActive?: boolean;
}

export interface ShippingSettingsConfig {
  defaultBaseRate: number;
  defaultBaseWeightGrams: number;
  defaultExtraWeightStepGrams: number;
  defaultExtraWeightRate: number;
}

export interface ShippingCalculationResult {
  shippingFee: number;
  baseRate: number;
  weightCharge: number;
  chargeableWeightGrams: number;
  isFreeShipping: boolean;
  matchedZoneName: string | null;
  estimatedDays: string;
}

export const getOrCreateShippingSettings = async () => {
  let settings = await ShippingSettings.findOne({ key: "default" }).lean();
  if (!settings) {
    const created = await ShippingSettings.create({ key: "default" });
    settings = created.toObject();
  }
  return settings;
};

export const computeShippingFee = (params: {
  district?: string;
  items: ShippingCalculableItem[];
  zones: ShippingZoneRateConfig[];
  settings: ShippingSettingsConfig;
}): ShippingCalculationResult => {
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
    if (item.freeShipping) continue;
    const weight = Math.max(0, Number(item.weightGrams) || 0);
    const qty = Math.max(1, Number(item.quantity) || 1);
    chargeableWeightGrams += weight * qty;
  }

  const normalizedDistrict = (district || "").trim().toLowerCase();
  const matchedZone = normalizedDistrict
    ? zones.find(
        (zone) =>
          zone.isActive !== false &&
          zone.districts.some(
            (d) => d.trim().toLowerCase() === normalizedDistrict,
          ),
      )
    : undefined;

  const baseRate = matchedZone
    ? matchedZone.baseRate
    : settings.defaultBaseRate;
  const baseWeightGrams = matchedZone
    ? matchedZone.baseWeightGrams
    : settings.defaultBaseWeightGrams;
  const extraWeightStepGrams = Math.max(
    1,
    matchedZone
      ? matchedZone.extraWeightStepGrams
      : settings.defaultExtraWeightStepGrams,
  );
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

export const calculateOrderShippingFee = async (params: {
  district: string;
  items: ShippingCalculableItem[];
}): Promise<ShippingCalculationResult> => {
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

import { BetaAnalyticsDataClient } from "@google-analytics/data";
import { GoogleAuth, JWT } from "google-auth-library";
import type { TrafficSourceValue } from "../models/TrafficStat.ts";

export interface Ga4TrafficResult {
  configured: boolean;
  available: boolean;
  visitors: Record<TrafficSourceValue, number>;
}

const EMPTY_VISITORS: Record<TrafficSourceValue, number> = {
  facebook: 0,
  google: 0,
  youtube: 0,
  organic: 0,
};

const mapGa4SourceToBucket = (rawSource: string): TrafficSourceValue => {
  const s = rawSource.toLowerCase();
  if (
    s.includes("facebook") ||
    s.includes("fb") ||
    s.includes("instagram") ||
    s === "ig"
  ) {
    return "facebook";
  }
  if (s.includes("youtube") || s.includes("youtu.be")) {
    return "youtube";
  }
  if (s.includes("google")) {
    return "google";
  }
  return "organic";
};

let cachedClient: BetaAnalyticsDataClient | null = null;

const getGa4Client = (): {
  client: BetaAnalyticsDataClient;
  propertyId: string;
} | null => {
  const propertyId = process.env.GA4_PROPERTY_ID?.trim();
  const clientEmail = process.env.GA4_CLIENT_EMAIL?.trim();
  const rawKey = process.env.GA4_PRIVATE_KEY?.trim();

  if (!propertyId || !clientEmail || !rawKey) {
    return null;
  }

  if (!cachedClient) {
    const authClient = new JWT({
      email: clientEmail,
      key: rawKey.replace(/\\n/g, "\n"),
      scopes: ["https://www.googleapis.com/auth/analytics.readonly"],
    });
    const auth = new GoogleAuth({ authClient });
    cachedClient = new BetaAnalyticsDataClient({ auth });
  }

  return { client: cachedClient, propertyId };
};

export const fetchGa4TrafficBySource = async (
  days: number,
): Promise<Ga4TrafficResult> => {
  const config = getGa4Client();
  if (!config) {
    return {
      configured: false,
      available: false,
      visitors: { ...EMPTY_VISITORS },
    };
  }

  try {
    const [response] = await config.client.runReport({
      property: `properties/${config.propertyId}`,
      dateRanges: [
        {
          startDate: `${Math.max(1, days - 1)}daysAgo`,
          endDate: "today",
        },
      ],
      dimensions: [{ name: "sessionSource" }],
      metrics: [{ name: "sessions" }],
    });

    const visitors: Record<TrafficSourceValue, number> = { ...EMPTY_VISITORS };

    for (const row of response.rows || []) {
      const sourceName = row.dimensionValues?.[0]?.value || "";
      const sessions = Number(row.metricValues?.[0]?.value || 0);
      if (Number.isFinite(sessions) && sessions > 0) {
        const bucket = mapGa4SourceToBucket(sourceName);
        visitors[bucket] += sessions;
      }
    }

    return {
      configured: true,
      available: true,
      visitors,
    };
  } catch (error) {
    console.warn(
      "[GA4] Unable to fetch GA4 report (falling back to first-party stats):",
      error instanceof Error ? error.message : error,
    );
    return {
      configured: true,
      available: false,
      visitors: { ...EMPTY_VISITORS },
    };
  }
};

import crypto from "node:crypto";
import type { Request } from "express";

export type MetaStandardEventName =
  | "PageView"
  | "ViewContent"
  | "AddToCart"
  | "InitiateCheckout"
  | "Purchase"
  | "Lead"
  | "Contact"
  | "Search"
  | "CompleteRegistration";

export interface MetaCapiUserInput {
  email?: string;
  phone?: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  city?: string;
  state?: string;
  country?: string;
  externalId?: string;
  fbp?: string;
  fbc?: string;
  clientIpAddress?: string;
  clientUserAgent?: string;
}

export interface MetaCapiContentItem {
  id: string;
  quantity: number;
  item_price?: number;
}

export interface MetaCapiCustomData {
  currency?: string;
  value?: number;
  content_name?: string;
  content_category?: string;
  content_type?: "product" | "product_group";
  content_ids?: string[];
  contents?: MetaCapiContentItem[];
  num_items?: number;
  order_id?: string;
  search_string?: string;
}

export interface MetaCapiEventPayload {
  eventName: MetaStandardEventName;
  eventId?: string;
  eventSourceUrl?: string;
  actionSource?: "website" | "app" | "email" | "chat" | "phone_call" | "other";
  userData?: MetaCapiUserInput;
  customData?: MetaCapiCustomData;
}

const DEFAULT_GRAPH_API_VERSION = "v21.0";

const sha256 = (value: string): string =>
  crypto.createHash("sha256").update(value).digest("hex");

const normalizeAndHash = (value?: string): string | undefined => {
  const cleaned = value?.trim().toLowerCase();
  return cleaned ? sha256(cleaned) : undefined;
};

const normalizePhoneAndHash = (phone?: string): string | undefined => {
  if (!phone) return undefined;
  let digits = phone.replace(/\D/g, "");
  if (!digits) return undefined;

  // Normalize Bangladesh local mobile numbers (01XXXXXXXXX -> 8801XXXXXXXXX)
  if (digits.length === 11 && digits.startsWith("01")) {
    digits = `88${digits}`;
  }

  return sha256(digits);
};

const normalizeCountryAndHash = (country?: string): string | undefined => {
  const cleaned = country?.trim().toLowerCase();
  if (!cleaned) return undefined;
  const code = cleaned === "bangladesh" ? "bd" : cleaned.slice(0, 2);
  return sha256(code);
};

const splitFullName = (
  fullName?: string,
): { firstName?: string; lastName?: string } => {
  const cleaned = fullName?.trim();
  if (!cleaned) return {};
  const parts = cleaned.split(/\s+/);
  const firstName = parts[0];
  const lastName = parts.length > 1 ? parts.slice(1).join(" ") : undefined;
  return { firstName, lastName };
};

export const extractClientIp = (req: Request): string | undefined => {
  const forwardedFor = req.headers["x-forwarded-for"];
  if (Array.isArray(forwardedFor) && forwardedFor[0]) {
    return forwardedFor[0].trim();
  }
  if (typeof forwardedFor === "string" && forwardedFor.trim()) {
    return forwardedFor.split(",")[0]?.trim();
  }
  return req.ip || undefined;
};

export const extractRequestMetaContext = (
  req: Request,
  metaTracking?: {
    eventId?: string;
    fbp?: string;
    fbc?: string;
    eventSourceUrl?: string;
  },
) => {
  const cookies = (req.cookies ?? {}) as Record<string, string | undefined>;
  const referer =
    typeof req.headers.referer === "string" ? req.headers.referer : undefined;
  const userAgent =
    typeof req.headers["user-agent"] === "string"
      ? req.headers["user-agent"]
      : undefined;

  return {
    eventId: metaTracking?.eventId?.trim() || undefined,
    fbp: metaTracking?.fbp?.trim() || cookies._fbp || undefined,
    fbc: metaTracking?.fbc?.trim() || cookies._fbc || undefined,
    eventSourceUrl: metaTracking?.eventSourceUrl?.trim() || referer,
    clientIpAddress: extractClientIp(req),
    clientUserAgent: userAgent,
  };
};

/**
 * Sends a server-side event to Meta Conversions API.
 * Safe no-op when META_PIXEL_ID or META_CAPI_ACCESS_TOKEN is not configured,
 * and never throws so primary checkout/lead requests are never blocked.
 */
export const sendMetaCapiEvent = async (
  payload: MetaCapiEventPayload,
): Promise<{ sent: boolean; reason?: string }> => {
  const pixelId = process.env.META_PIXEL_ID?.trim();
  const accessToken = process.env.META_CAPI_ACCESS_TOKEN?.trim();

  if (!pixelId || !accessToken) {
    return { sent: false, reason: "meta_capi_not_configured" };
  }

  const graphVersion =
    process.env.META_GRAPH_API_VERSION?.trim() || DEFAULT_GRAPH_API_VERSION;
  const testEventCode = process.env.META_TEST_EVENT_CODE?.trim();

  const u = payload.userData ?? {};
  const nameParts =
    !u.firstName && !u.lastName ? splitFullName(u.fullName) : {};
  const firstName = u.firstName || nameParts.firstName;
  const lastName = u.lastName || nameParts.lastName;

  const user_data: Record<string, unknown> = {};
  const em = normalizeAndHash(u.email);
  const ph = normalizePhoneAndHash(u.phone);
  const fn = normalizeAndHash(firstName);
  const ln = normalizeAndHash(lastName);
  const ct = normalizeAndHash(u.city);
  const st = normalizeAndHash(u.state);
  const country = normalizeCountryAndHash(u.country);
  const externalId = normalizeAndHash(u.externalId);

  if (em) user_data.em = [em];
  if (ph) user_data.ph = [ph];
  if (fn) user_data.fn = [fn];
  if (ln) user_data.ln = [ln];
  if (ct) user_data.ct = [ct];
  if (st) user_data.st = [st];
  if (country) user_data.country = [country];
  if (externalId) user_data.external_id = [externalId];
  if (u.clientIpAddress) user_data.client_ip_address = u.clientIpAddress;
  if (u.clientUserAgent) user_data.client_user_agent = u.clientUserAgent;
  if (u.fbp) user_data.fbp = u.fbp;
  if (u.fbc) user_data.fbc = u.fbc;

  const eventEntry: Record<string, unknown> = {
    event_name: payload.eventName,
    event_time: Math.floor(Date.now() / 1000),
    action_source: payload.actionSource || "website",
    user_data,
  };

  if (payload.eventId) {
    eventEntry.event_id = payload.eventId;
  }
  if (payload.eventSourceUrl) {
    eventEntry.event_source_url = payload.eventSourceUrl;
  }
  if (payload.customData && Object.keys(payload.customData).length > 0) {
    eventEntry.custom_data = payload.customData;
  }

  const requestBody: Record<string, unknown> = {
    data: [eventEntry],
  };
  if (testEventCode) {
    requestBody.test_event_code = testEventCode;
  }

  try {
    const endpoint = `https://graph.facebook.com/${graphVersion}/${pixelId}/events?access_token=${encodeURIComponent(accessToken)}`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      console.error(
        `[Meta CAPI] Failed (${response.status}) for ${payload.eventName}:`,
        errorText,
      );
      return { sent: false, reason: `http_${response.status}` };
    }

    return { sent: true };
  } catch (error) {
    console.error(`[Meta CAPI] Error sending ${payload.eventName}:`, error);
    return { sent: false, reason: "network_error" };
  }
};

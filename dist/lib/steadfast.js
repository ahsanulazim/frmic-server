import crypto from "node:crypto";
const DEFAULT_BASE_URL = "https://portal.packzy.com/api/v1";
export const STEADFAST_FIELD_LIMITS = {
    invoice: 100,
    recipient_name: 100,
    recipient_phone: 40,
    recipient_address: 450,
    note: 450,
};
export const FINAL_DELIVERY_STATUSES = new Set([
    "delivered",
    "partial_delivered",
    "cancelled",
]);
export class SteadfastApiError extends Error {
    constructor(statusCode, message, details) {
        super(message);
        this.name = "SteadfastApiError";
        this.statusCode = statusCode;
        this.details = details;
    }
}
const getBaseUrl = () => (process.env.STEADFAST_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, "");
const getCredentials = () => {
    const apiKey = process.env.STEADFAST_API_KEY?.trim();
    const secretKey = process.env.STEADFAST_SECRET_KEY?.trim();
    if (!apiKey || !secretKey) {
        throw new SteadfastApiError(500, "Steadfast API credentials are not configured on the server.");
    }
    return { apiKey, secretKey };
};
/**
 * Steadfast replaces \r\n, \r, \n, \t with a single space and truncates over-long values.
 * We sanitize and enforce field limits before sending so nothing is unexpectedly mangled.
 */
export const sanitizeSteadfastText = (value, maxLength) => {
    const cleaned = value.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim();
    return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
};
export const sanitizeOrderPayload = (input) => {
    const invoice = sanitizeSteadfastText(input.invoice, STEADFAST_FIELD_LIMITS.invoice);
    const recipient_name = sanitizeSteadfastText(input.recipient_name, STEADFAST_FIELD_LIMITS.recipient_name);
    const recipient_phone = sanitizeSteadfastText(input.recipient_phone, STEADFAST_FIELD_LIMITS.recipient_phone);
    const recipient_address = sanitizeSteadfastText(input.recipient_address, STEADFAST_FIELD_LIMITS.recipient_address);
    if (!invoice || !recipient_name || !recipient_phone || !recipient_address) {
        throw new SteadfastApiError(400, "Missing required courier fields: invoice, recipient_name, recipient_phone, recipient_address.");
    }
    const payload = {
        invoice,
        recipient_name,
        recipient_phone,
        recipient_address,
        cod_amount: Math.max(0, Math.round(Number(input.cod_amount) || 0)),
    };
    if (input.note) {
        payload.note = sanitizeSteadfastText(input.note, STEADFAST_FIELD_LIMITS.note);
    }
    if (input.alternative_phone) {
        payload.alternative_phone = sanitizeSteadfastText(input.alternative_phone, STEADFAST_FIELD_LIMITS.recipient_phone);
    }
    if (input.recipient_email) {
        payload.recipient_email = input.recipient_email.trim();
    }
    if (input.item_description) {
        payload.item_description = sanitizeSteadfastText(input.item_description, STEADFAST_FIELD_LIMITS.note);
    }
    if (typeof input.total_lot === "number" && input.total_lot > 0) {
        payload.total_lot = input.total_lot;
    }
    if (input.delivery_type === 0 || input.delivery_type === 1) {
        payload.delivery_type = input.delivery_type;
    }
    return payload;
};
async function steadfastRequest(path, options = {}) {
    const { method = "GET", body, query, skipAuth = false } = options;
    const url = new URL(`${getBaseUrl()}${path}`);
    if (query) {
        for (const [key, val] of Object.entries(query)) {
            if (val !== undefined && val !== "") {
                url.searchParams.set(key, String(val));
            }
        }
    }
    const headers = {
        "Content-Type": "application/json",
    };
    if (!skipAuth) {
        const { apiKey, secretKey } = getCredentials();
        headers["Api-Key"] = apiKey;
        headers["Secret-Key"] = secretKey;
    }
    const response = await fetch(url.toString(), {
        method,
        headers,
        body: method === "POST" && body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
    });
    const rawText = await response.text();
    let parsed = rawText;
    try {
        parsed = rawText ? JSON.parse(rawText) : {};
    }
    catch {
        // keep rawText if non-JSON
    }
    if (!response.ok) {
        // Never retry 401 in a loop — 10 failures in 5 mins triggers a 60-min 429 block
        const message = (typeof parsed === "object" &&
            parsed !== null &&
            "message" in parsed &&
            typeof parsed.message === "string" &&
            parsed.message) ||
            `Steadfast API error (${response.status})`;
        throw new SteadfastApiError(response.status, message, parsed);
    }
    return parsed;
}
// Simple 12-hour cache for police stations lookup
let policeStationsCache = null;
const POLICE_STATIONS_TTL_MS = 12 * 60 * 60 * 1000;
export const steadfastService = {
    ping: () => steadfastRequest("/ping", { skipAuth: true }),
    createOrder: (input) => steadfastRequest("/create_order", {
        method: "POST",
        body: sanitizeOrderPayload(input),
    }),
    createBulkOrders: (items) => {
        if (items.length === 0 || items.length > 500) {
            throw new SteadfastApiError(400, "Bulk order accepts between 1 and 500 parcels per request.");
        }
        return steadfastRequest("/create_order/bulk-order", {
            method: "POST",
            body: items.map(sanitizeOrderPayload),
        });
    },
    createBulkOrdersExtended: (items) => {
        if (items.length === 0 || items.length > 500) {
            throw new SteadfastApiError(400, "Bulk order accepts between 1 and 500 parcels per request.");
        }
        return steadfastRequest("/create_order/bulk-order/extended", {
            method: "POST",
            body: items.map(sanitizeOrderPayload),
        });
    },
    getStatusByCid: (consignmentId) => steadfastRequest(`/status_by_cid/${encodeURIComponent(String(consignmentId))}`),
    getStatusByCidWithReturnStatus: (consignmentId) => steadfastRequest(`/status_by_cid_with_return_status/${encodeURIComponent(String(consignmentId))}`),
    getStatusByInvoice: (invoice) => steadfastRequest(`/status_by_invoice/${encodeURIComponent(invoice)}`),
    getStatusByTrackingCode: (trackingCode) => steadfastRequest(`/status_by_trackingcode/${encodeURIComponent(trackingCode)}`),
    getTrackingsByInvoice: (invoice) => steadfastRequest(`/trackings_by_invoice/${encodeURIComponent(invoice)}`),
    getParcelStatuses: () => steadfastRequest("/parcel_statuses"),
    getParcelsByStatus: (status, page) => steadfastRequest(`/parcel_statuses/${encodeURIComponent(status)}`, { query: { page } }),
    getStats: (params) => steadfastRequest("/stats", { query: params }),
    createPickupRequest: (payload) => steadfastRequest("/create_pickup_request", {
        method: "POST",
        body: payload,
    }),
    createReturnRequest: (payload) => steadfastRequest("/create_return_request", {
        method: "POST",
        body: payload,
    }),
    getReturnRequests: (page) => steadfastRequest("/get_return_requests", { query: { page } }),
    getReturnRequestById: (id) => steadfastRequest(`/get_return_request/${encodeURIComponent(String(id))}`),
    getBalance: () => steadfastRequest("/get_balance"),
    getPayments: (page) => steadfastRequest("/payments", { query: { page } }),
    getPaymentById: (paymentId) => steadfastRequest(`/payments/${encodeURIComponent(String(paymentId))}`),
    getPoliceStations: async () => {
        if (policeStationsCache && policeStationsCache.expiresAt > Date.now()) {
            return policeStationsCache.data;
        }
        const data = await steadfastRequest("/police_stations");
        policeStationsCache = {
            data,
            expiresAt: Date.now() + POLICE_STATIONS_TTL_MS,
        };
        return data;
    },
    fraudCheck: (phone) => steadfastRequest(`/fraud_check/${encodeURIComponent(phone.trim())}`),
};
export const verifySteadfastWebhookSignature = (rawBody, signatureHeader, authHeader) => {
    const token = process.env.STEADFAST_WEBHOOK_TOKEN?.trim();
    if (!token) {
        return false;
    }
    // If Authorization header is present, ensure Bearer token matches
    if (authHeader && authHeader !== `Bearer ${token}`) {
        return false;
    }
    if (!signatureHeader) {
        return false;
    }
    const expectedHex = crypto
        .createHmac("sha256", token)
        .update(rawBody)
        .digest("hex");
    const expectedBuf = Buffer.from(expectedHex, "utf8");
    const givenBuf = Buffer.from(signatureHeader.trim(), "utf8");
    if (expectedBuf.length !== givenBuf.length) {
        return false;
    }
    return crypto.timingSafeEqual(expectedBuf, givenBuf);
};

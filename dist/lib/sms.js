export class SmsServiceError extends Error {
    constructor(message = "We couldn't send the verification code right now. Please try again shortly.", statusCode = 503) {
        super(message);
        this.name = "SmsServiceError";
        this.statusCode = statusCode;
    }
}
/**
 * Normalizes Bangladeshi mobile numbers to 8801XXXXXXXXX (13 digits).
 * Accepts 01XXXXXXXXX, +8801XXXXXXXXX, or 8801XXXXXXXXX.
 */
export const normalizeBangladeshPhone = (raw) => {
    const cleaned = raw.replace(/[\s()-]/g, "").trim();
    if (/^01[3-9]\d{8}$/.test(cleaned)) {
        return `88${cleaned}`;
    }
    if (/^\+?8801[3-9]\d{8}$/.test(cleaned)) {
        return cleaned.replace(/^\+/, "");
    }
    throw new SmsServiceError("Please enter a valid Bangladeshi mobile number (e.g. 017XXXXXXXX).", 400);
};
export const sendAutomasSms = async ({ phone, message, }) => {
    const isMockMode = process.env.SMS_MOCK === "true";
    const apiKey = process.env.AUTOMAS_API_KEY?.trim();
    const senderId = process.env.AUTOMAS_SENDER_ID?.trim();
    const apiUrl = process.env.AUTOMAS_API_URL?.trim() ||
        "https://api.automas.com.bd/smsapiv4";
    if (isMockMode) {
        console.info(`[SMS MOCK] To: ${phone} | Message: "${message}"`);
        return { mocked: true };
    }
    if (!apiKey || !senderId) {
        console.error("[SMS] Missing AUTOMAS_API_KEY or AUTOMAS_SENDER_ID in environment.");
        throw new SmsServiceError("SMS verification is temporarily unavailable. Please try again later.", 503);
    }
    try {
        const response = await fetch(apiUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
            },
            body: JSON.stringify({
                api_key: apiKey,
                senderid: senderId,
                type: "text",
                scheduledDateTime: "",
                msg: message,
                contacts: phone,
            }),
            signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) {
            console.error(`[SMS] Automas HTTP error: ${response.status} ${response.statusText}`);
            throw new SmsServiceError();
        }
        const data = (await response.json());
        const firstResult = data?.response?.[0];
        if (!firstResult || firstResult.status !== 0) {
            console.error("[SMS] Automas rejected request. Status code:", firstResult?.status, data);
            throw new SmsServiceError();
        }
        return {};
    }
    catch (error) {
        if (error instanceof SmsServiceError) {
            throw error;
        }
        console.error("[SMS] Network or unexpected error:", error);
        throw new SmsServiceError();
    }
};
export const getAutomasBalance = async () => {
    const apiKey = process.env.AUTOMAS_API_KEY?.trim();
    if (!apiKey) {
        return { balance: 0, available: false };
    }
    try {
        const url = `https://api.automas.com.bd/getbalancev2?apikey=${encodeURIComponent(apiKey)}`;
        const response = await fetch(url, { method: "GET" });
        if (!response.ok) {
            return { balance: 0, available: false };
        }
        const data = (await response.json());
        const parsed = Number(data?.response);
        if (!Number.isFinite(parsed)) {
            return { balance: 0, available: false };
        }
        return { balance: parsed, available: true };
    }
    catch (error) {
        console.warn("[SMS] Failed to fetch Automas balance:", error);
        return { balance: 0, available: false };
    }
};

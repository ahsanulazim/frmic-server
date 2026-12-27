import mongoose from "mongoose";
import { ContactMessage } from "../models/ContactMessage.js";
import { extractRequestMetaContext, sendMetaCapiEvent, } from "../lib/metaCapi.js";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TURNSTILE_TEST_SECRET = "1x0000000000000000000000000000000AA";
const verifyTurnstileToken = async (token, remoteIp) => {
    const secretKey = process.env.TURNSTILE_SECRET_KEY ||
        (process.env.NODE_ENV !== "production" ? TURNSTILE_TEST_SECRET : "");
    if (!secretKey) {
        throw new Error("TURNSTILE_SECRET_KEY is not configured on the server.");
    }
    const body = new URLSearchParams({
        secret: secretKey,
        response: token,
    });
    if (remoteIp) {
        body.append("remoteip", remoteIp);
    }
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: {
            "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
    });
    if (!response.ok) {
        return { success: false, errorCodes: ["turnstile-request-failed"] };
    }
    const data = (await response.json());
    return {
        success: Boolean(data.success),
        errorCodes: data["error-codes"],
    };
};
export const createContactMessage = async (req, res, next) => {
    try {
        const { firstName, lastName, email, phone, subject, message, turnstileToken, metaTracking, } = req.body ?? {};
        const cleanFirstName = String(firstName || "").trim();
        const cleanLastName = String(lastName || "").trim();
        const cleanEmail = String(email || "").trim().toLowerCase();
        const cleanPhone = String(phone || "").trim();
        const cleanSubject = String(subject || "").trim();
        const cleanMessage = String(message || "").trim();
        const cleanToken = String(turnstileToken || "").trim();
        if (!cleanFirstName ||
            !cleanLastName ||
            !cleanEmail ||
            !cleanPhone ||
            !cleanSubject ||
            !cleanMessage) {
            res.status(400).json({ message: "All required fields must be filled." });
            return;
        }
        if (!EMAIL_REGEX.test(cleanEmail)) {
            res.status(400).json({ message: "Please provide a valid email address." });
            return;
        }
        if (cleanPhone.length < 6 || cleanPhone.length > 30) {
            res.status(400).json({ message: "Please provide a valid phone number." });
            return;
        }
        if (cleanMessage.length < 10) {
            res
                .status(400)
                .json({ message: "Message must be at least 10 characters long." });
            return;
        }
        if (!cleanToken) {
            res
                .status(400)
                .json({ message: "Please complete the Turnstile verification." });
            return;
        }
        const forwardedFor = req.headers["x-forwarded-for"];
        const remoteIp = Array.isArray(forwardedFor)
            ? forwardedFor[0]
            : typeof forwardedFor === "string"
                ? forwardedFor.split(",")[0]?.trim()
                : req.ip;
        const turnstileResult = await verifyTurnstileToken(cleanToken, remoteIp);
        if (!turnstileResult.success) {
            res.status(400).json({
                message: "Security verification failed. Please try again.",
                errorCodes: turnstileResult.errorCodes,
            });
            return;
        }
        const contact = await ContactMessage.create({
            firstName: cleanFirstName,
            lastName: cleanLastName,
            email: cleanEmail,
            phone: cleanPhone,
            subject: cleanSubject,
            message: cleanMessage,
            ipAddress: remoteIp || "",
        });
        const metaContext = extractRequestMetaContext(req, metaTracking);
        const leadEventId = metaContext.eventId || `lead_${String(contact._id)}`;
        void sendMetaCapiEvent({
            eventName: "Lead",
            eventId: leadEventId,
            eventSourceUrl: metaContext.eventSourceUrl,
            actionSource: "website",
            userData: {
                firstName: cleanFirstName,
                lastName: cleanLastName,
                email: cleanEmail,
                phone: cleanPhone,
                fbp: metaContext.fbp,
                fbc: metaContext.fbc,
                clientIpAddress: metaContext.clientIpAddress || remoteIp,
                clientUserAgent: metaContext.clientUserAgent,
            },
            customData: {
                content_name: cleanSubject,
            },
        });
        res.status(201).json({
            message: "Thank you for reaching out! We will get back to you soon.",
            contact: {
                _id: contact._id,
                firstName: contact.firstName,
                lastName: contact.lastName,
                email: contact.email,
                subject: contact.subject,
                createdAt: contact.createdAt,
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const getAdminContactMessages = async (req, res, next) => {
    try {
        const page = Math.max(1, Number(req.query.page) || 1);
        const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
        const status = String(req.query.status || "").trim();
        const filter = {};
        if (["new", "read", "replied", "archived"].includes(status)) {
            filter.status = status;
        }
        const [messages, total] = await Promise.all([
            ContactMessage.find(filter)
                .sort({ createdAt: -1 })
                .skip((page - 1) * limit)
                .limit(limit)
                .lean(),
            ContactMessage.countDocuments(filter),
        ]);
        res.json({
            messages,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
            },
        });
    }
    catch (error) {
        next(error);
    }
};
export const updateContactMessageStatus = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        const status = String(req.body?.status || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid message ID" });
            return;
        }
        if (!["new", "read", "replied", "archived"].includes(status)) {
            res.status(400).json({ message: "Invalid status value" });
            return;
        }
        const updated = await ContactMessage.findByIdAndUpdate(id, { status }, { new: true }).lean();
        if (!updated) {
            res.status(404).json({ message: "Message not found" });
            return;
        }
        res.json({ message: "Status updated", contact: updated });
    }
    catch (error) {
        next(error);
    }
};
export const deleteContactMessage = async (req, res, next) => {
    try {
        const id = String(req.params.id || "");
        if (!mongoose.Types.ObjectId.isValid(id)) {
            res.status(400).json({ message: "Invalid message ID" });
            return;
        }
        const deleted = await ContactMessage.findByIdAndDelete(id).lean();
        if (!deleted) {
            res.status(404).json({ message: "Message not found" });
            return;
        }
        res.json({ message: "Message deleted" });
    }
    catch (error) {
        next(error);
    }
};

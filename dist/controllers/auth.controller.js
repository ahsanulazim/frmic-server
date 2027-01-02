import crypto from "node:crypto";
import { sendEmail } from "../lib/email/client.js";
import { buildVerificationOtpEmail } from "../lib/email/templates/verificationOtp.js";
import { getAdminAuth } from "../lib/firebaseAdmin.js";
import { EmailOtp } from "../models/EmailOtp.js";
import { User } from "../models/User.js";
const SESSION_COOKIE_NAME = "session";
const FIVE_DAYS = 60 * 60 * 24 * 5 * 1000;
const EMAIL_OTP_EXPIRY_SECONDS = 5 * 60;
const EMAIL_OTP_RESEND_COOLDOWN_SECONDS = 60;
const EMAIL_OTP_MAX_RESENDS = 3;
const EMAIL_OTP_MAX_ATTEMPTS = 5;
const getOtpSecret = () => process.env.OTP_SECRET?.trim() || "frmic-email-otp-secret";
const hashEmailOtp = (normalizedEmail, otp) => crypto
    .createHmac("sha256", getOtpSecret())
    .update(`email:${normalizedEmail}:${otp}`)
    .digest("hex");
const safeCompareHex = (a, b) => {
    const bufA = Buffer.from(a, "hex");
    const bufB = Buffer.from(b, "hex");
    if (bufA.length !== bufB.length)
        return false;
    return crypto.timingSafeEqual(bufA, bufB);
};
const getCookieOptions = () => {
    const isProd = process.env.NODE_ENV === "production";
    const domain = process.env.COOKIE_DOMAIN || (isProd ? ".studiojonaki.com" : undefined);
    return {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        ...(domain ? { domain } : {}),
        path: "/",
    };
};
export const createSession = async (req, res) => {
    try {
        const { idToken } = req.body;
        if (!idToken) {
            res.status(400).json({ message: "idToken is required" });
            return;
        }
        const sessionCookie = await getAdminAuth().createSessionCookie(idToken, {
            expiresIn: FIVE_DAYS,
        });
        res.cookie(SESSION_COOKIE_NAME, sessionCookie, {
            ...getCookieOptions(),
            maxAge: FIVE_DAYS,
        });
        res.status(200).json({ status: "success" });
    }
    catch (error) {
        console.error("Failed to create session cookie:", error);
        res.status(401).json({ message: "Unauthorized" });
    }
};
export const clearSession = (_req, res) => {
    res.clearCookie(SESSION_COOKIE_NAME, getCookieOptions());
    res.status(200).json({ status: "logged_out" });
};
export const getSessionUser = async (req, res) => {
    try {
        const sessionCookie = req.cookies?.[SESSION_COOKIE_NAME];
        if (!sessionCookie) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const decoded = await getAdminAuth().verifySessionCookie(sessionCookie, true);
        res.status(200).json({
            user: {
                uid: decoded.uid,
                email: decoded.email ?? null,
                name: decoded.name ?? null,
            },
        });
    }
    catch {
        res.status(401).json({ message: "Unauthorized" });
    }
};
export const sendVerificationOtp = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        const rawEmail = req.user?.email;
        if (!firebaseUid || !rawEmail) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const normalizedEmail = rawEmail.toLowerCase().trim();
        const user = await User.findOne({ firebaseUid })
            .select("name email emailVerified")
            .lean();
        if (user?.emailVerified) {
            res.status(200).json({
                status: "already_verified",
                alreadyVerified: true,
                message: "Email is already verified.",
            });
            return;
        }
        const now = new Date();
        const existing = await EmailOtp.findOne({ email: normalizedEmail });
        let nextResendCount = 0;
        if (existing && existing.expiresAt > now) {
            const elapsedMs = now.getTime() - existing.lastSentAt.getTime();
            if (elapsedMs < EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000) {
                const retryAfterSeconds = Math.ceil((EMAIL_OTP_RESEND_COOLDOWN_SECONDS * 1000 - elapsedMs) / 1000);
                res.status(429).json({
                    message: `Please wait ${retryAfterSeconds}s before requesting a new code.`,
                    retryAfterSeconds,
                });
                return;
            }
            if (existing.resendCount >= EMAIL_OTP_MAX_RESENDS) {
                res.status(429).json({
                    message: "Maximum OTP resend limit reached. Please wait a few minutes and try again.",
                });
                return;
            }
            nextResendCount = existing.resendCount + 1;
        }
        const otp = crypto.randomInt(100000, 1000000).toString();
        const { subject, html, text } = buildVerificationOtpEmail({
            otp,
            expiresInMinutes: Math.floor(EMAIL_OTP_EXPIRY_SECONDS / 60),
            name: user?.name,
        });
        await sendEmail({
            to: normalizedEmail,
            subject,
            html,
            text,
            tags: [{ name: "category", value: "email_verification_otp" }],
        });
        const otpHash = hashEmailOtp(normalizedEmail, otp);
        const expiresAt = new Date(now.getTime() + EMAIL_OTP_EXPIRY_SECONDS * 1000);
        await EmailOtp.findOneAndUpdate({ email: normalizedEmail }, {
            email: normalizedEmail,
            otpHash,
            attempts: 0,
            resendCount: nextResendCount,
            lastSentAt: now,
            expiresAt,
        }, { upsert: true, returnDocument: "after" });
        res.status(200).json({
            status: "sent",
            expiresInSeconds: EMAIL_OTP_EXPIRY_SECONDS,
            resendAfterSeconds: EMAIL_OTP_RESEND_COOLDOWN_SECONDS,
        });
    }
    catch (error) {
        next(error);
    }
};
export const verifyEmailOtp = async (req, res, next) => {
    try {
        const firebaseUid = req.user?.uid;
        const rawEmail = req.user?.email;
        if (!firebaseUid || !rawEmail) {
            res.status(401).json({ message: "Unauthorized" });
            return;
        }
        const { otp } = req.body;
        const trimmedOtp = typeof otp === "string" ? otp.trim() : "";
        if (!/^\d{6}$/.test(trimmedOtp)) {
            res
                .status(400)
                .json({ message: "Please enter a valid 6-digit verification code." });
            return;
        }
        const normalizedEmail = rawEmail.toLowerCase().trim();
        const record = await EmailOtp.findOne({ email: normalizedEmail });
        const now = new Date();
        if (!record || record.expiresAt <= now) {
            res.status(400).json({
                message: "Verification code has expired. Please request a new one.",
            });
            return;
        }
        if (record.attempts >= EMAIL_OTP_MAX_ATTEMPTS) {
            res.status(429).json({
                message: "Too many failed attempts. Please request a new verification code.",
            });
            return;
        }
        const incomingHash = hashEmailOtp(normalizedEmail, trimmedOtp);
        const isMatch = safeCompareHex(record.otpHash, incomingHash);
        if (!isMatch) {
            record.attempts += 1;
            await record.save();
            const remainingAttempts = Math.max(0, EMAIL_OTP_MAX_ATTEMPTS - record.attempts);
            res.status(400).json({
                message: remainingAttempts > 0
                    ? `Invalid verification code. ${remainingAttempts} attempt(s) remaining.`
                    : "Too many failed attempts. Please request a new verification code.",
            });
            return;
        }
        await EmailOtp.deleteOne({ _id: record._id });
        await getAdminAuth().updateUser(firebaseUid, { emailVerified: true });
        const updatedUser = await User.findOneAndUpdate({ firebaseUid }, { emailVerified: true }, { returnDocument: "after" }).select("-firebaseUid");
        if (!updatedUser) {
            res.status(404).json({ message: "User not found" });
            return;
        }
        res.status(200).json({
            status: "verified",
            user: updatedUser,
        });
    }
    catch (error) {
        next(error);
    }
};

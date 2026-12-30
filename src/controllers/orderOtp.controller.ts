import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { OrderOtp } from "../models/OrderOtp.ts";
import {
  normalizeBangladeshPhone,
  sendAutomasSms,
  SmsServiceError,
} from "../lib/sms.ts";

export const OTP_EXPIRY_SECONDS = 5 * 60; // 5 minutes
export const RESEND_COOLDOWN_SECONDS = 60;
const MAX_RESENDS = 3;
const MAX_VERIFY_ATTEMPTS = 5;

const getOtpSecret = () =>
  process.env.OTP_SECRET?.trim() || "frmic-order-otp-secret";

export const hashOrderOtp = (normalizedPhone: string, otp: string): string =>
  crypto
    .createHmac("sha256", getOtpSecret())
    .update(`${normalizedPhone}:${otp}`)
    .digest("hex");

const safeCompareHex = (a: string, b: string): boolean => {
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

export class OtpValidationError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const sendOrderOtp = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { phone } = req.body as { phone?: string };
    if (!phone || typeof phone !== "string" || !phone.trim()) {
      res.status(400).json({ message: "Phone number is required." });
      return;
    }

    const normalizedPhone = normalizeBangladeshPhone(phone);
    const now = new Date();
    const existing = await OrderOtp.findOne({ phone: normalizedPhone });

    let nextResendCount = 0;

    if (existing && existing.expiresAt > now) {
      const elapsedMs = now.getTime() - existing.lastSentAt.getTime();
      if (elapsedMs < RESEND_COOLDOWN_SECONDS * 1000) {
        const retryAfterSeconds = Math.ceil(
          (RESEND_COOLDOWN_SECONDS * 1000 - elapsedMs) / 1000,
        );
        res.status(429).json({
          message: `Please wait ${retryAfterSeconds}s before requesting a new code.`,
          retryAfterSeconds,
        });
        return;
      }

      if (existing.resendCount >= MAX_RESENDS) {
        res.status(429).json({
          message:
            "Maximum OTP resend limit reached. Please wait a few minutes and try again.",
        });
        return;
      }

      nextResendCount = existing.resendCount + 1;
    }

    const otp = crypto.randomInt(100000, 1000000).toString();
    const message = `Your order verification OTP is ${otp}. Valid for 5 minutes.`;

    const smsResult = await sendAutomasSms({
      phone: normalizedPhone,
      message,
    });

    const otpHash = hashOrderOtp(normalizedPhone, otp);
    const expiresAt = new Date(now.getTime() + OTP_EXPIRY_SECONDS * 1000);

    await OrderOtp.findOneAndUpdate(
      { phone: normalizedPhone },
      {
        $set: {
          phone: normalizedPhone,
          otpHash,
          attempts: 0,
          resendCount: nextResendCount,
          lastSentAt: now,
          expiresAt,
        },
      },
      { upsert: true, returnDocument: "after" },
    );

    res.status(200).json({
      message: "Verification code sent to your mobile number.",
      expiresInSeconds: OTP_EXPIRY_SECONDS,
      resendCooldownSeconds: RESEND_COOLDOWN_SECONDS,
      ...(smsResult.mocked ? { mocked: true } : {}),
    });
  } catch (error) {
    if (error instanceof SmsServiceError) {
      res.status(error.statusCode).json({ message: error.message });
      return;
    }
    next(error);
  }
};

export const verifyOrderOtpOrThrow = async (
  rawPhone: string,
  rawOtp?: string,
): Promise<string> => {
  const normalizedPhone = normalizeBangladeshPhone(rawPhone);
  const otp = typeof rawOtp === "string" ? rawOtp.trim() : "";

  if (!/^\d{6}$/.test(otp)) {
    throw new OtpValidationError(
      400,
      "Please enter the 6-digit verification code.",
    );
  }

  const record = await OrderOtp.findOne({ phone: normalizedPhone });
  if (!record || record.expiresAt <= new Date()) {
    throw new OtpValidationError(
      400,
      "Verification code has expired. Please request a new one.",
    );
  }

  if (record.attempts >= MAX_VERIFY_ATTEMPTS) {
    throw new OtpValidationError(
      429,
      "Too many incorrect attempts. Please request a new verification code.",
    );
  }

  const expectedHash = hashOrderOtp(normalizedPhone, otp);
  if (!safeCompareHex(record.otpHash, expectedHash)) {
    record.attempts += 1;
    await record.save();

    const remaining = Math.max(0, MAX_VERIFY_ATTEMPTS - record.attempts);
    throw new OtpValidationError(
      400,
      remaining > 0
        ? `Invalid verification code. ${remaining} attempt${remaining === 1 ? "" : "s"} remaining.`
        : "Too many incorrect attempts. Please request a new verification code.",
    );
  }

  return normalizedPhone;
};

export const consumeOrderOtp = async (normalizedPhone: string) => {
  await OrderOtp.deleteOne({ phone: normalizedPhone });
};

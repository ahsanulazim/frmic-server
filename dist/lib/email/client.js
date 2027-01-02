import { Resend } from "resend";
export class EmailServiceError extends Error {
    constructor(message, statusCode = 502) {
        super(message);
        this.name = "EmailServiceError";
        this.statusCode = statusCode;
    }
}
let resendInstance = null;
function getResendClient() {
    const apiKey = process.env.RESEND_API_KEY?.trim();
    if (!apiKey) {
        throw new EmailServiceError("RESEND_API_KEY is not configured.", 500);
    }
    if (!resendInstance) {
        resendInstance = new Resend(apiKey);
    }
    return resendInstance;
}
function getDefaultFromAddress() {
    const from = process.env.EMAIL_FROM?.trim();
    if (!from) {
        throw new EmailServiceError("EMAIL_FROM is not configured.", 500);
    }
    return from;
}
/**
 * Reusable transactional email sender backed by Resend.
 * Designed for OTP, order confirmation, order completion, and future notifications.
 */
export async function sendEmail(options) {
    const resend = getResendClient();
    const from = getDefaultFromAddress();
    const { data, error } = await resend.emails.send({
        from,
        to: options.to,
        subject: options.subject,
        html: options.html,
        ...(options.text ? { text: options.text } : {}),
        ...(options.replyTo ? { replyTo: options.replyTo } : {}),
        ...(options.cc ? { cc: options.cc } : {}),
        ...(options.bcc ? { bcc: options.bcc } : {}),
        ...(options.tags ? { tags: options.tags } : {}),
    }, options.idempotencyKey
        ? { idempotencyKey: options.idempotencyKey }
        : undefined);
    if (error || !data?.id) {
        console.error("Resend email error:", error);
        throw new EmailServiceError(error?.message || "Failed to send email via Resend.", 502);
    }
    return { id: data.id };
}

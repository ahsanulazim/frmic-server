import { Resend } from "resend";

export interface SendEmailTag {
  name: string;
  value: string;
}

export interface SendEmailOptions {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string | string[];
  cc?: string | string[];
  bcc?: string | string[];
  tags?: SendEmailTag[];
  idempotencyKey?: string;
}

export class EmailServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = "EmailServiceError";
    this.statusCode = statusCode;
  }
}

let resendInstance: Resend | null = null;

function getResendClient(): Resend {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new EmailServiceError("RESEND_API_KEY is not configured.", 500);
  }
  if (!resendInstance) {
    resendInstance = new Resend(apiKey);
  }
  return resendInstance;
}

function getDefaultFromAddress(): string {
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
export async function sendEmail(
  options: SendEmailOptions,
): Promise<{ id: string }> {
  const resend = getResendClient();
  const from = getDefaultFromAddress();

  const { data, error } = await resend.emails.send(
    {
      from,
      to: options.to,
      subject: options.subject,
      html: options.html,
      ...(options.text ? { text: options.text } : {}),
      ...(options.replyTo ? { replyTo: options.replyTo } : {}),
      ...(options.cc ? { cc: options.cc } : {}),
      ...(options.bcc ? { bcc: options.bcc } : {}),
      ...(options.tags ? { tags: options.tags } : {}),
    },
    options.idempotencyKey
      ? { idempotencyKey: options.idempotencyKey }
      : undefined,
  );

  if (error || !data?.id) {
    console.error("Resend email error:", error);
    throw new EmailServiceError(
      error?.message || "Failed to send email via Resend.",
      502,
    );
  }

  return { id: data.id };
}

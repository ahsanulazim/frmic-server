import {
  escapeHtml,
  getFrontendBaseUrl,
  renderBaseEmailLayout,
} from "./baseLayout.ts";

const ENVELOPE_ILLUSTRATION_URL =
  "https://res.cloudinary.com/dr4q0y8ym/image/upload/v1798881511/Envelope.png";

interface VerificationOtpEmailParams {
  otp: string;
  expiresInMinutes: number;
  name?: string;
}

export function buildVerificationOtpEmail({
  otp,
  expiresInMinutes,
}: VerificationOtpEmailParams): { subject: string; html: string; text: string } {
  const digits = otp.replace(/\D/g, "").slice(0, 6).split("");
  const paddedMinutes = String(expiresInMinutes).padStart(2, "0");
  const contactUrl = `${getFrontendBaseUrl()}/contact-us`;

  const digitBoxesHtml = digits
    .map(
      (digit) => `
      <td align="center" valign="middle" style="padding:0 5px;">
        <div style="width:42px;height:46px;line-height:46px;background-color:#f3f1ef;border:1px solid #dbd6d0;border-radius:10px;font-size:22px;font-weight:700;color:#111827;text-align:center;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">
          ${escapeHtml(digit)}
        </div>
      </td>`,
    )
    .join("");

  const bodyHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td align="center" style="padding:4px 0 22px 0;">
          <img src="${ENVELOPE_ILLUSTRATION_URL}" alt="One Time Password" width="210" style="display:block;width:210px;max-width:100%;height:auto;border:0;outline:none;text-decoration:none;" />
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:0 12px 6px 12px;">
          <h1 style="margin:0;font-size:23px;line-height:1.3;font-weight:700;color:#18181b;letter-spacing:-0.01em;">
            Here is your One Time Password
          </h1>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:0 12px 24px 12px;">
          <p style="margin:0;font-size:17px;line-height:1.45;font-weight:400;color:#27272a;">
            to verify your Framic account
          </p>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:0 0 22px 0;">
          <table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center">
            <tr>
              ${digitBoxesHtml}
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:0 12px 10px 12px;">
          <p style="margin:0;font-size:15px;line-height:1.4;font-weight:600;color:#7b1f12;">
            Valid for ${escapeHtml(paddedMinutes)} mins
          </p>
        </td>
      </tr>
    </table>
  `;

  const footerHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td align="center" style="padding:12px 12px 6px 12px;">
          <p style="margin:0;font-size:14px;line-height:1.5;color:#27272a;">
            Having trouble verifying your email?
          </p>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:0 12px;">
          <p style="margin:0;font-size:14px;line-height:1.5;color:#27272a;">
            Please <a href="${escapeHtml(contactUrl)}" style="color:#18181b;text-decoration:underline;font-weight:500;">Contact</a> Framic Administrator for assistance
          </p>
        </td>
      </tr>
    </table>
  `;

  const html = renderBaseEmailLayout({
    previewText: `Your Framic verification code is ${otp}. Valid for ${paddedMinutes} mins.`,
    bodyHtml,
    footerHtml,
  });

  const text = [
    "Here is your One Time Password to verify your Framic account:",
    "",
    otp,
    "",
    `Valid for ${paddedMinutes} mins.`,
    "",
    `Having trouble verifying your email? Contact Framic Administrator: ${contactUrl}`,
  ].join("\n");

  return {
    subject: `Your verification code is ${otp}`,
    html,
    text,
  };
}

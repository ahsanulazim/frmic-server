const FRAMIC_LOGO_URL =
  "https://res.cloudinary.com/dr4q0y8ym/image/upload/v1798881511/logo.png";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getFrontendBaseUrl(): string {
  return (
    process.env.FRONTEND_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    "https://framic.studiojonaki.com"
  ).replace(/\/+$/, "");
}

interface BaseEmailLayoutParams {
  previewText: string;
  bodyHtml: string;
  footerHtml?: string;
}

/**
 * Shared warm-cream card layout for all Framic transactional emails.
 */
export function renderBaseEmailLayout({
  previewText,
  bodyHtml,
  footerHtml,
}: BaseEmailLayoutParams): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Framic</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700&display=swap" rel="stylesheet" />
</head>
<body style="margin:0;padding:0;background-color:#f6f1eb;font-family:'Manrope',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;color:#1c1917;-webkit-font-smoothing:antialiased;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;">${escapeHtml(previewText)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f6f1eb;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:540px;background-color:#fbf6f0;background-image:linear-gradient(180deg,#f7eee4 0%,#fdfaf6 38%,#fbf5ee 100%);border:1.5px solid #e6d5c3;border-radius:20px;overflow:hidden;">
          <!-- Header / Brand Logo -->
          <tr>
            <td align="center" style="padding:36px 28px 18px 28px;">
              <img src="${FRAMIC_LOGO_URL}" alt="Framic" width="150" style="display:block;height:auto;max-width:160px;border:0;outline:none;text-decoration:none;" />
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td align="center" style="padding:8px 28px 24px 28px;">
              ${bodyHtml}
            </td>
          </tr>

          ${
            footerHtml
              ? `<!-- Footer -->
          <tr>
            <td align="center" style="padding:8px 28px 36px 28px;">
              ${footerHtml}
            </td>
          </tr>`
              : ""
          }
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

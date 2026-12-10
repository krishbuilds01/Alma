import { Resend } from "resend";
import {
  DEFAULT_INSTITUTION_NAME,
  EMAIL_LOGO_PATH,
  buildEmailUrl,
  getEmailBaseUrl,
} from "@/lib/config";

export { buildEmailUrl, getEmailBaseUrl };

export type EmailButtonVariant = "primary" | "dark" | "emerald" | "slate";

const BUTTON_BACKGROUND_COLORS: Record<EmailButtonVariant, string> = {
  primary: "#2563eb",
  dark: "#1c1917",
  emerald: "#059669",
  slate: "#475569",
};

/** Escapes special HTML characters in user- or admin-supplied email copy. */
export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export interface AlmaEmailTemplateOptions {
  bodyHtml: string;
  ctaLabel?: string;
  ctaPath?: string;
  ctaVariant?: EmailButtonVariant;
  institutionName?: string;
  footerSignOff?: string;
  previewText?: string;
}

/**
 * Renders a branded Alma transactional HTML email featuring the official
 * institutional/Alma logo and button/portal links guaranteed to use the
 * non-localhost production URL.
 */
export function buildAlmaEmailHtml({
  bodyHtml,
  ctaLabel,
  ctaPath = "/",
  ctaVariant = "dark",
  institutionName = DEFAULT_INSTITUTION_NAME,
  footerSignOff = "Warm regards,",
  previewText,
}: AlmaEmailTemplateOptions): string {
  const portalUrl = getEmailBaseUrl();
  const logoUrl = buildEmailUrl(EMAIL_LOGO_PATH);
  const safeInstitution = escapeHtml(institutionName || DEFAULT_INSTITUTION_NAME);
  const buttonColor = BUTTON_BACKGROUND_COLORS[ctaVariant];
  const ctaHref = buildEmailUrl(ctaPath);

  const previewHtml = previewText
    ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;font-size:1px;line-height:1px;">${escapeHtml(previewText)}</div>`
    : "";

  const ctaHtml = ctaLabel
    ? `<div style="margin:26px 0 6px 0;">
        <a href="${escapeHtml(ctaHref)}" target="_blank" rel="noopener noreferrer" style="background-color:${buttonColor};color:#ffffff;padding:12px 24px;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;display:inline-block;letter-spacing:0.01em;">
          ${escapeHtml(ctaLabel)}
        </a>
      </div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body style="margin:0;padding:0;background-color:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
    ${previewHtml}
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f5f5f4;padding:28px 14px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background-color:#ffffff;border:1px solid #e7e5e4;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="padding:20px 28px 18px 28px;background-color:#ffffff;border-bottom:1px solid #e7e5e4;">
                <a href="${escapeHtml(portalUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;text-decoration:none;">
                  <img src="${escapeHtml(logoUrl)}" alt="Alma · ${safeInstitution} Alumni Mentorship Network" width="230" style="display:block;max-width:230px;width:100%;height:auto;border:0;outline:none;text-decoration:none;" />
                </a>
              </td>
            </tr>
            <tr>
              <td style="padding:26px 28px;color:#1e293b;font-size:15px;line-height:1.65;">
                ${bodyHtml}
                ${ctaHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:18px 28px 22px 28px;background-color:#fafaf9;border-top:1px solid #e7e5e4;font-size:13px;color:#64748b;line-height:1.55;">
                ${escapeHtml(footerSignOff)}<br />
                <strong style="color:#334155;">Alumni Relations Office</strong><br />
                <span>${safeInstitution}</span> &middot;
                <a href="${escapeHtml(portalUrl)}" target="_blank" rel="noopener noreferrer" style="color:#c2410c;text-decoration:none;font-weight:600;">
                  Open Alma Portal
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface SendAlmaEmailOptions {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
  apiKey?: string;
}

export interface SendAlmaEmailResult {
  sent: boolean;
  skipped: boolean;
  error?: unknown;
}

/**
 * Dispatches a transactional email through Resend when RESEND_API_KEY is configured.
 */
export async function sendAlmaEmail({
  to,
  subject,
  text,
  html,
  apiKey = process.env.RESEND_API_KEY,
}: SendAlmaEmailOptions): Promise<SendAlmaEmailResult> {
  if (!apiKey) {
    return { sent: false, skipped: true };
  }

  const recipients = Array.isArray(to) ? to : [to];
  const fromEmail = process.env.RESEND_FROM_EMAIL || "onboarding@resend.dev";
  const resend = new Resend(apiKey);
  const { data, error } = await resend.emails.send({
    from: fromEmail,
    to: recipients,
    subject,
    text,
    html,
  });

  if (error) {
    return { sent: false, skipped: false, error };
  }

  try {
    const mongooseMod = await import("mongoose");
    if (mongooseMod.default.connection.readyState === 1) {
      const { EmailDispatchLog } = await import("@/lib/models/AdminOps");
      const firstRecipient = recipients[0] || "";
      const domain = firstRecipient.includes("@")
        ? firstRecipient.split("@").pop() || "unknown"
        : "unknown";
      await EmailDispatchLog.create({
        recipientDomain: domain.toLowerCase(),
        subject: subject.slice(0, 200),
        providerId: data?.id,
        createdAt: new Date(),
      });
    }
  } catch {
    // Telemetry must never block email delivery
  }

  return { sent: true, skipped: false };
}

import nodemailer, { type Transporter } from 'nodemailer';
import type { AppConfig } from '../config.js';
import { StorageDomainError } from '../storage/types.js';

export interface OtpMailDeliveryResult {
  delivered: boolean;
  provider: 'resend' | 'smtp' | 'none';
}

export interface OtpMailer {
  isConfigured(): boolean;
  sendPasswordResetOtp(input: {
    to: string;
    otp: string;
    expiresMinutes: number;
  }): Promise<OtpMailDeliveryResult>;
}

function buildOtpEmailContent(otp: string, expiresMinutes: number): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `${otp} is your SmartVault password reset code`;
  const text = [
    'SmartVault Cloud Storage — Password Reset Verification',
    '',
    `Your 6-digit verification code is: ${otp}`,
    '',
    `This code expires in ${expiresMinutes} minutes and can only be used once.`,
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#F0F5FA;padding:32px 16px;color:#102A43;">
      <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border:1px solid #D9E2EC;border-radius:16px;padding:28px;">
        <div style="font-size:13px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#007BFF;">
          SmartVault Security
        </div>
        <h2 style="margin:8px 0 12px;font-size:22px;color:#102A43;">Reset your password</h2>
        <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#486581;">
          Enter the 6-digit verification code below to verify your identity and set a new SmartVault password.
        </p>
        <div style="background:#F0F5FA;border:1px solid #BCCCDC;border-radius:12px;padding:18px;text-align:center;margin-bottom:20px;">
          <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:0.28em;color:#007BFF;">
            ${otp}
          </div>
        </div>
        <p style="margin:0;font-size:12px;line-height:1.5;color:#627D98;">
          This code expires in <strong>${expiresMinutes} minutes</strong>. Never share this code with anyone. If you did not request a password reset, please ignore this email.
        </p>
      </div>
    </div>
  `;

  return { subject, text, html };
}

export function createOtpMailer(config: AppConfig): OtpMailer {
  const hasResend = Boolean(config.resendApiKey);
  const resolvedSmtpHost =
    config.smtpHost ||
    (config.smtpUser.toLowerCase().endsWith('@gmail.com') ? 'smtp.gmail.com' : '');
  const hasSmtp = Boolean(resolvedSmtpHost && config.smtpUser && config.smtpPass);

  let cachedTransporter: Transporter | null = null;
  function getTransporter(): Transporter {
    if (!cachedTransporter) {
      cachedTransporter = nodemailer.createTransport({
        host: resolvedSmtpHost,
        port: config.smtpPort,
        secure: config.smtpSecure,
        auth: {
          user: config.smtpUser,
          pass: config.smtpPass,
        },
      });
    }
    return cachedTransporter;
  }

  return {
    isConfigured(): boolean {
      return hasResend || hasSmtp;
    },

    async sendPasswordResetOtp({ to, otp, expiresMinutes }): Promise<OtpMailDeliveryResult> {
      const { subject, text, html } = buildOtpEmailContent(otp, expiresMinutes);

      if (hasResend) {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${config.resendApiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: config.emailFrom,
            to: [to],
            subject,
            text,
            html,
          }),
        });
        if (!res.ok) {
          const body = await res.text().catch(() => '');
          throw new StorageDomainError(
            'EMAIL_DELIVERY_FAILED',
            `Unable to send verification email (${res.status}): ${body || 'Resend error'}`,
            502
          );
        }
        return { delivered: true, provider: 'resend' };
      }

      if (hasSmtp) {
        try {
          await getTransporter().sendMail({
            from: config.emailFrom,
            to,
            subject,
            text,
            html,
          });
          return { delivered: true, provider: 'smtp' };
        } catch (err) {
          throw new StorageDomainError(
            'EMAIL_DELIVERY_FAILED',
            err instanceof Error ? `SMTP delivery failed: ${err.message}` : 'SMTP delivery failed',
            502
          );
        }
      }

      return { delivered: false, provider: 'none' };
    },
  };
}

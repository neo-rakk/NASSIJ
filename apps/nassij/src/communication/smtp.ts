import nodemailer from 'nodemailer';
import { z } from 'zod';
import type { MailSubmission } from '../../../../packages/shared/src/mail.ts';

export const smtpSettings = z.strictObject({
  host: z.hostname().max(253),
  port: z.coerce.number().int().min(1).max(65535),
  security: z.enum(['tls', 'starttls']),
  user: z.string().trim().min(1).max(254),
  password: z.string().min(1).max(1024),
  from: z.email().max(254),
});

type SmtpSettings = z.infer<typeof smtpSettings>;
type Smtp = SmtpSettings & { transport: 'smtp' };

export function smtpEnvironment(settings: SmtpSettings | undefined): NodeJS.ProcessEnv {
  if (!settings) return {};
  return {
    NASSIJ_SMTP_HOST: settings.host, NASSIJ_SMTP_PORT: String(settings.port), NASSIJ_SMTP_SECURITY: settings.security,
    NASSIJ_SMTP_USER: settings.user, NASSIJ_SMTP_PASSWORD: settings.password, NASSIJ_SMTP_FROM: settings.from,
  };
}

export function smtpEnvironmentSettings(environment: NodeJS.ProcessEnv): SmtpSettings | undefined {
  const data = {
    host: environment.NASSIJ_SMTP_HOST, port: environment.NASSIJ_SMTP_PORT,
    security: environment.NASSIJ_SMTP_SECURITY, user: environment.NASSIJ_SMTP_USER,
    password: environment.NASSIJ_SMTP_PASSWORD, from: environment.NASSIJ_SMTP_FROM,
  };
  if (!Object.values(data).some(Boolean)) return;
  const parsed = smtpSettings.safeParse(data);
  if (!parsed.success) throw new Error('SMTP_CONFIGURATION_INVALID');
  return parsed.data;
}

export function smtpConfig(environment: NodeJS.ProcessEnv): Smtp | undefined {
  const settings = smtpEnvironmentSettings(environment);
  return settings && { ...settings, transport: 'smtp' };
}

function transporter(mail: SmtpSettings) {
  return nodemailer.createTransport({
    host: mail.host, port: mail.port, secure: mail.security === 'tls',
    requireTLS: mail.security === 'starttls', tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true },
    auth: { user: mail.user, pass: mail.password }, connectionTimeout: 5000,
    greetingTimeout: 5000, socketTimeout: 10_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
}

export async function verifySmtp(mail: SmtpSettings) {
  const relay = transporter(mail);
  try {
    await relay.verify();
    return true;
  } catch {
    return false;
  } finally {
    relay.close();
  }
}

export async function deliverSmtp(mail: Smtp, to: string, subject: string, body: string): Promise<MailSubmission> {
  const relay = transporter(mail);
  try {
    const result = await relay.sendMail({ from: mail.from, to, subject, text: body });
    return result.accepted.length ? 'accepted' : 'failed';
  } catch (error) {
    // An explicit rejection is safe to handle as a failure. An interrupted submission may already be accepted.
    const response = (error as { responseCode?: number } | undefined)?.responseCode;
    return typeof response === 'number' && response >= 400 && response < 600 ? 'failed' : 'uncertain';
  } finally {
    relay.close();
  }
}

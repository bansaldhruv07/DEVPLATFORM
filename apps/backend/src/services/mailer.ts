import type { Env } from '../config/env';
import logger from '../config/logger';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

/**
 * How account email leaves the server. With no mailer, the features that need one are
 * switched off and say so; nothing pretends that a message was sent.
 */
export interface Mailer {
  send(email: Email): Promise<void>;
}

const RESEND_URL = 'https://api.resend.com/emails';

/** Sends over HTTPS, because several hosts block the SMTP ports on their free plans. */
export const createResendMailer = (apiKey: string, from: string, url = RESEND_URL): Mailer => ({
  async send({ to, subject, text }) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'User-Agent': 'DevPlatform',
      },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(15_000),
    });
    // Only the status is reported: the reply can repeat the address it was sent to.
    if (!response.ok) throw new Error(`The email provider answered ${response.status}`);
  },
});

/** Local development without a provider: the message is printed where you can read it. */
export const createConsoleMailer = (): Mailer => ({
  async send({ to, subject, text }) {
    logger.info(`Email NOT sent (no provider configured)\nTo: ${to}\nSubject: ${subject}\n${text}`);
  },
});

export const createMailer = (env: Env): Mailer | undefined => {
  if (env.RESEND_API_KEY && env.MAIL_FROM) return createResendMailer(env.RESEND_API_KEY, env.MAIL_FROM);
  // Never in production: the printed link would let anyone who reads the logs take the account.
  return env.NODE_ENV === 'development' ? createConsoleMailer() : undefined;
};

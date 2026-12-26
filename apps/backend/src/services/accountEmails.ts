import type { UserDoc } from '../models/User';
import { issueEmailToken } from './emailTokens';
import type { Mailer } from './mailer';

/**
 * The token goes after the "#". Browsers never send that part to a server, so it stays
 * out of the web host's logs and out of the Referer header.
 */
const link = (site: string, path: string, token: string) => `${site}${path}#token=${token}`;

export const sendVerification = async (mailer: Mailer, site: string, user: UserDoc) => {
  const token = await issueEmailToken(user.id, 'verify');
  await mailer.send({
    to: user.email,
    subject: 'Confirm your email address',
    text: [
      'Confirm this address for your DevPlatform account:',
      link(site, '/verify-email', token),
      'The link works once, for 24 hours. If you did not create this account, ignore this message and do not open the link.',
    ].join('\n\n'),
  });
};

export const sendPasswordReset = async (mailer: Mailer, site: string, user: UserDoc) => {
  const token = await issueEmailToken(user.id, 'reset');
  await mailer.send({
    to: user.email,
    subject: 'Reset your password',
    text: [
      'Choose a new password for your DevPlatform account:',
      link(site, '/reset-password', token),
      'The link works once, for 30 minutes. If you did not ask for it, ignore this message: your password has not changed.',
    ].join('\n\n'),
  });
};

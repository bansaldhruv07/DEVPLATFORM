/**
 * Repositories sometimes contain credentials by mistake. Those are blanked before a
 * chunk is stored, embedded or sent to the model, keeping every line where it was so
 * that citations still point at the right place. This catches common shapes, not every
 * possible secret.
 */
const REDACTED = '[redacted]';

/** Whole values that identify themselves by their prefix. */
const TOKENS = [
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bAIza[0-9A-Za-z_-]{35}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g,
  /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/g,
  /\bsk-[A-Za-z0-9_-]{32,}\b/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
];

/** The password inside a connection string. */
const URL_PASSWORD = /(\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@"'`]+:)([^@\s/"'`$<{]{3,})(@)/gi;

/**
 * A long literal given to something named like a secret. Requiring a letter and a
 * digit and no spaces leaves messages, paths and placeholders alone.
 */
const ASSIGNED =
  /\b([\w-]*(?:secret|passwd|password|api[_-]?key|access[_-]?key|private[_-]?key|token)[\w-]*["']?\s*[:=]\s*["'])(?=[^"'\s]*\d)(?=[^"'\s]*[A-Za-z])([A-Za-z0-9+/_=.-]{16,})(["'])/gi;

const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;

export const redactSecrets = (text: string): string => {
  let clean = text.replace(PRIVATE_KEY, (block) =>
    block
      .split('\n')
      .map(() => REDACTED)
      .join('\n')
  );
  for (const pattern of TOKENS) clean = clean.replace(pattern, REDACTED);
  return clean.replace(URL_PASSWORD, `$1${REDACTED}$3`).replace(ASSIGNED, `$1${REDACTED}$3`);
};

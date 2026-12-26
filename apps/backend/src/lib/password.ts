import { z } from 'zod';

/** bcrypt reads only the first 72 bytes, and one character can take up to four of them. */
const MAX_BYTES = 72;

/** The rule for a password being chosen. Signing in does not apply it to old passwords. */
export const newPassword = z
  .string()
  .min(8, 'Use at least 8 characters')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= MAX_BYTES, {
    message: `Use at most ${MAX_BYTES} characters, or fewer if they are accented letters or emoji`,
  });

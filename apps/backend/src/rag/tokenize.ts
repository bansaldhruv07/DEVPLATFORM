const STOP_WORDS = new Set(
  ('a an and are as at be by can do does for from how i in is it of on or that the this to ' +
    'what when where which why with you your').split(' ')
);

/** Crude plural folding ("tokens" → "token"). Applied to documents and queries alike. */
const stem = (word: string): string =>
  word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;

/**
 * Tokenise text the way programmers search it: `getUserById` and `get_user_by_id`
 * both match "user", and the whole identifier still matches exactly.
 */
export const tokenize = (text: string): string[] => {
  const tokens: string[] = [];

  for (const word of text.split(/[^A-Za-z0-9_]+/)) {
    if (!word) continue;

    const parts = word
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2') // camelCase
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2') // HTTPServer
      .split(/[_\s]+/)
      .filter(Boolean);

    if (parts.length > 1) tokens.push(word.toLowerCase().replace(/_/g, ''));

    for (const part of parts) {
      const lower = part.toLowerCase();
      if (lower.length > 1 && !STOP_WORDS.has(lower)) tokens.push(stem(lower));
    }
  }

  return tokens;
};

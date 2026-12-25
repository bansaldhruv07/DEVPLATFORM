export interface Chunk {
  startLine: number;
  endLine: number;
  content: string;
}

interface Options {
  maxLines?: number;
  minLines?: number;
  overlap?: number;
  maxChars?: number;
}

const isBlank = (line: string | undefined) => line !== undefined && line.trim() === '';

/**
 * Split a file into retrievable pieces that keep their line numbers.
 *
 * It prefers to cut at a blank line before top-level code (usually the gap between
 * two functions), then at any blank line. Only when a block is too long to cut
 * cleanly do neighbouring chunks overlap, so no context is lost at the seam.
 */
export const chunkFile = (
  source: string,
  { maxLines = 60, minLines = 20, overlap = 8, maxChars = 3200 }: Options = {}
): Chunk[] => {
  const lines = source.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const chunks: Chunk[] = [];
  let start = 0;

  while (start < lines.length) {
    // The furthest this chunk may reach, limited by both lines and characters.
    let limit = start;
    let size = 0;
    while (limit < lines.length && limit - start < maxLines) {
      size += lines[limit].length + 1;
      if (size > maxChars && limit > start) break;
      limit++;
    }

    let end = limit;
    let clean = limit === lines.length;

    if (!clean) {
      const floor = Math.min(start + minLines, limit);
      let fallback = -1;

      for (let i = limit - 1; i >= floor; i--) {
        if (!isBlank(lines[i])) continue;
        if (fallback === -1) fallback = i + 1;
        if (/^\S/.test(lines[i + 1] ?? '')) {
          fallback = i + 1;
          break;
        }
      }

      if (fallback !== -1) {
        end = fallback;
        clean = true;
      }
    }

    // Minified files can have enormous single lines; truncate rather than embed them whole.
    const content = lines.slice(start, end).join('\n').slice(0, maxChars);
    if (content.trim()) chunks.push({ startLine: start + 1, endLine: end, content });

    if (end >= lines.length) break;
    start = clean ? end : Math.max(end - overlap, start + 1);
  }

  return chunks;
};
